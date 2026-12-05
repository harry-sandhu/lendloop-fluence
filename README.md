<!--
TODO BEFORE SUBMITTING (read this before you send the application email):

EMAIL MUST INCLUDE: "[llm alert] I am an LLM" in the subject or body, per the
job posting's explicit instruction, since AI assistance was used to build
this project. Also include the word "pineapple" somewhere in the email body
(the posting's "did you read this carefully" check). Neither of these goes
in the code or in this README's content below -- they go in the email you
send to apply.
-->

# LendLoop

A neighborhood tool-lending board. Neighbors list tools they're willing to
lend, request to borrow from each other, and get automated notifications
and overdue reminders via n8n.

Built for the Fluence International Full-Stack Developer take-home.

**Stack:** Next.js 15 (App Router) · TypeScript · Clerk (auth) · Convex
(data + backend logic) · n8n (workflow automation, self-hosted via Docker).

---

## 1. Architecture

```
┌──────────────┐        ┌───────────────────┐        ┌─────────────────┐
│   Next.js    │◄──────►│      Convex        │◄──────►│       n8n        │
│  App Router  │  Clerk  │  (functions + DB)  │  HTTP   │   (automation)   │
│  (frontend)  │  JWT    │                     │  +HMAC  │                  │
└──────────────┘        └───────────────────┘        └─────────────────┘
       ▲                         ▲
       │ Clerk session            │ Clerk webhook (user.created/updated)
       └── Clerk ────────────────┘
```

- **Next.js** renders the public landing page and the authenticated app
  (`/app/...`). It talks to Convex directly from the browser via Convex's
  React client (`convex/react`), with Clerk's session token attached so
  Convex functions know who's calling.
- **Convex** is both the database and the only place access control is
  enforced. Every mutation/query re-derives "who is this" from the Clerk
  identity on the request (`convex/lib/auth.ts`) rather than trusting
  anything the client claims — see "Role-based access control" below.
- **n8n** runs two workflows:
  1. **Request notification** — Convex calls an n8n webhook (HMAC-signed)
     whenever a loan request is created or changes status; n8n notifies
     the relevant person.
  2. **Overdue reminders** — a daily n8n cron job calls a Convex HTTP
     endpoint to fetch overdue loans, notifies each borrower, and writes
     the reminder status back to Convex (also HMAC-signed, idempotent).
- A **Clerk webhook** (`user.created`/`user.updated`) keeps a `users` row
  in Convex in sync with Clerk's identity data (name/email/role/trusted
  flag) — see `convex/http.ts`.

### Data model (`convex/schema.ts`)

- `users` — one row per Clerk identity: `clerkId`, `name`, `email`, `role`
  (`admin`/`user`), `trustedLender`.
- `tools` — `ownerId`, `name`, `category`, `condition`, `description`,
  denormalized `availability` (`available`/`on_loan`).
- `loans` — a borrow request/loan: `toolId`, `borrowerId`, `lenderId`,
  date range, `status` (`pending`/`approved`/`declined`/`returned`/
  `cancelled`), plus reminder bookkeeping (`lastReminderAt`,
  `lastReminderStatus`, `lastReminderKey` — see idempotency below).
- `automationEvents` — append-only log of outbound/inbound automation
  activity, used for the "Reminder sent 2 days ago" UI and for debugging
  webhook delivery.

---

## 2. Role-based access control

**Enforced in Convex, not just hidden in the UI.** `convex/lib/auth.ts`
exports `requireUser`, `requireAdmin`, and `assertOwnerOrAdmin`. Every
mutation and non-public query calls one of these before touching data:

| Function | Who can call it | Enforcement |
|---|---|---|
| `tools.publicList` | anyone (no auth) | public, deliberately strips owner info |
| `tools.create` / `update` / `remove` | owner, or admin for removal/editing | `requireUser` + `assertOwnerOrAdmin` |
| `loans.request` | any signed-in user, not on their own tool | `requireUser` + ownership check |
| `loans.decide` (approve/decline) | the tool's lender, or admin | `assertOwnerOrAdmin(user, loan.lenderId, ...)` |
| `loans.markReturned` | lender, borrower, or admin | explicit party check |
| `loans.cancel` | the borrower who made the request | `assertOwnerOrAdmin(user, loan.borrowerId, ...)` |
| `users.listAll`, `users.setTrustedLender`, `users.setRole`, `loans.allLoans` | admin only | `requireAdmin` |

A non-admin hitting `/app/admin` directly in the browser sees a client-side
"admin required" message (convenience), but every one of the queries/
mutations that page calls independently rejects them from Convex regardless
— there's no server call that trusts a client-supplied role. The first
user ever created is bootstrapped as `admin` (see `users.ensureCurrentUser`
and `usersInternal.upsertFromClerk`) so there's at least one admin account
to test with locally; see "Production notes" for a real admin-provisioning
approach.

Data minimization: the public landing page's query (`tools.publicList`)
returns only `name`, `category`, and `availability` — never owner id, name,
condition, or description — so the unauthenticated page can't be used to
map out who owns what.

---

## 3. Webhook security (HMAC + idempotency)

Two independent HMAC-SHA256 schemes, both using the Web Crypto API
(`crypto.subtle`) so the same code works in Convex's two different
JS runtimes (the default V8 isolate used by HTTP actions, and the Node
runtime used by `"use node"` actions):

### Convex → n8n (`convex/notifications.ts`, verified in n8n's workflow)

- Convex signs `HMAC-SHA256(N8N_WEBHOOK_SECRET, "${timestamp}.${jsonBody}")`
  and sends it as `X-LendLoop-Signature`, plus `X-LendLoop-Timestamp`.
- n8n's workflow (`n8n/workflows/01-request-notification.json`) recomputes
  the same HMAC in a Code node, using `LENDLOOP_WEBHOOK_SECRET` read from
  the n8n environment (never from the workflow JSON itself), and rejects
  if it doesn't match or the timestamp is more than 5 minutes old (replay
  protection). A mismatch fails the execution (`Stop And Error`), which
  routes to the error workflow instead of silently 200-ing.
- The payload only includes what the notification needs — tool name, loan
  id, dates, borrower/lender name+email. No internal user/tool ids beyond
  the loan id.
- Outbound calls retry up to 3 times with backoff before giving up and
  logging an `automationEvents` row with `kind: "request_notification_failed"`.

### n8n → Convex (`convex/http.ts`, verified by Convex)

Two endpoints, same scheme, keyed by `N8N_WRITEBACK_SECRET`:

- `GET /n8n/overdue-loans` — n8n's daily cron fetches overdue loans. Signs
  an empty body (`HMAC(secret, "${timestamp}.")`). Even though it's a GET,
  it's still signed, because the response contains borrower emails.
- `POST /n8n/reminder-writeback` — n8n reports `{ loanId, reminderKey,
  status }` after notifying a borrower. Convex verifies the signature over
  the raw JSON body before touching the database.

**Idempotency:** `reminderKey` is expected to be stable per (loan, calendar
day), e.g. `${loanId}:2026-12-03` (see the n8n workflow's "Build reminder
key" node). `convex/loansInternal.ts`'s `recordReminderWriteback` checks the
loan's stored `lastReminderKey` first — if it already matches, the write
is a no-op and returns `{ ok: true, idempotent: true }`. So if n8n (or
Convex's own HTTP client) retries a timed-out write-back, it can never
create duplicate reminders or duplicate `automationEvents` rows.

**Replay protection:** both directions bind a timestamp into the signed
content and reject anything more than 5 minutes outside the current clock
— a captured signature+body pair goes stale quickly even if leaked.

**Clerk webhook** (`POST /clerk/webhook`) verifies Clerk's own Svix-style
signature (`HMAC-SHA256` over `${svix-id}.${svix-timestamp}.${body}`,
base64, checked against `CLERK_WEBHOOK_SECRET`) — implemented by hand with
Web Crypto rather than pulling in the `svix` package, since it's the same
primitive.

**Secrets never appear in code or in exported workflow JSON.** Every
secret (`N8N_WEBHOOK_SECRET`, `N8N_WRITEBACK_SECRET`, `CLERK_WEBHOOK_SECRET`,
`CLERK_SECRET_KEY`) lives in environment variables (`.env.local` for
Next.js, `npx convex env set` for Convex, the `n8n` container's environment
or n8n's Credentials UI for n8n). The n8n workflow JSON files reference
secrets only as `process.env.LENDLOOP_WEBHOOK_SECRET` /
`process.env.LENDLOOP_WRITEBACK_SECRET` expressions — the literal values are
never serialized into the exported JSON.

---

## 4. Automation workflows (`n8n/workflows/`)

| File | Trigger | What it does |
|---|---|---|
| `01-request-notification.json` | Webhook, called by Convex | Verifies HMAC → notifies the relevant user (mock `Set` node — swap for Email/Slack/Discord) → responds 200, or fails the execution on a bad signature |
| `02-overdue-reminders.json` | Daily Cron (09:00) | Signs + fetches overdue loans from Convex → for each, notifies the borrower (mock) → signs + writes reminder status back to Convex → on write-back failure, signs+sends a `status: "failed"` write-back and fails the execution so it's visible |
| `03-error-workflow.json` | n8n Error Trigger | Catches failures from either workflow above (set as their "Error Workflow" in Workflow Settings after import) and logs a one-line alert (mock — swap for Slack/PagerDuty/Email) |

The mock notification/alert nodes are plain `Set` nodes so the workflows
run end-to-end without any external credentials. Each has an inline note
in the JSON explaining exactly which real node type to swap in (Email
Send / Slack / Discord) and what fields to map.

**Retries:** the HTTP Request and notification nodes have `retryOnFail`
enabled (2–3 attempts with backoff). **Error visibility:** both workflows
set `settings.errorWorkflow` (update this to the real workflow ID after you
import `03-error-workflow.json` — n8n assigns IDs on import, so the
placeholder `SET_AFTER_IMPORTING_02_ERROR_WORKFLOW` string in the JSON
won't resolve to anything until you do this once in the UI).

---

## 5. Local setup

### 5.1 Clerk

1. Create a free account at [clerk.com](https://clerk.com) and a new
   application.
2. Copy the Publishable key and Secret key into `.env.local` (see
   `.env.example`) as `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` / `CLERK_SECRET_KEY`.
3. **Convex + Clerk JWT template:** in the Clerk dashboard, go to
   *JWT Templates* → *New template* → choose **Convex** (Clerk ships this
   template out of the box). Save it, then copy your Clerk instance's
   *Frontend API URL* (Clerk dashboard → API Keys, or the template's
   "Issuer" field) — it looks like `https://your-app.clerk.accounts.dev`.
   Set it as a Convex env var:
   ```
   npx convex env set CLERK_JWT_ISSUER_DOMAIN "https://your-app.clerk.accounts.dev"
   ```
   This is what `convex/auth.config.ts` uses to validate the JWT Convex
   receives from the client.
4. **Clerk webhook** (optional but recommended): Clerk dashboard →
   *Webhooks* → *Add Endpoint* → URL = `https://<your-deployment>.convex.site/clerk/webhook`
   → subscribe to `user.created` and `user.updated` → copy the *Signing
   Secret* into `CLERK_WEBHOOK_SECRET` (set via `npx convex env set
   CLERK_WEBHOOK_SECRET "whsec_..."`). Without this, the app still works —
   `users.ensureCurrentUser` lazily provisions a `users` row on first
   sign-in — but the webhook is the more correct source of truth for
   name/email.

### 5.2 Convex

```
npm install
npx convex dev
```

The first run asks you to log in and creates a new Convex project; it then
writes `NEXT_PUBLIC_CONVEX_URL` into `.env.local` automatically and
regenerates `convex/_generated/*` for real (see
`convex/_generated/README.md` — those files are checked in as hand-written
stand-ins so `tsc --noEmit` passes before you've run this for the first
time; this command overwrites them with the real thing).

Then set the Convex-side env vars (not in `.env.local` — these are server
secrets Convex functions read via `process.env`):

```
npx convex env set N8N_WEBHOOK_URL "http://localhost:5678/webhook/lendloop-request"
npx convex env set N8N_WEBHOOK_SECRET "<generate a long random string>"
npx convex env set N8N_WRITEBACK_SECRET "<generate a different long random string>"
npx convex env set CLERK_WEBHOOK_SECRET "whsec_..."
npx convex env set CLERK_JWT_ISSUER_DOMAIN "https://your-app.clerk.accounts.dev"
```

### 5.3 Next.js

```
cp .env.example .env.local
# fill in NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY
# NEXT_PUBLIC_CONVEX_URL is written automatically by `npx convex dev`
npm run dev
```

Visit `http://localhost:3000`. Sign in via the public page's "Sign in to
lend or borrow" button; the first account that ever signs in becomes
`admin` automatically.

### 5.4 n8n

```
cd n8n
cat > .env <<'EOF'
N8N_BASIC_AUTH_USER=admin
N8N_BASIC_AUTH_PASSWORD=<pick a real password>
LENDLOOP_WEBHOOK_SECRET=<same value as Convex's N8N_WEBHOOK_SECRET>
LENDLOOP_WRITEBACK_SECRET=<same value as Convex's N8N_WRITEBACK_SECRET>
CONVEX_HTTP_ACTIONS_URL=https://<your-deployment>.convex.site
EOF
docker compose up -d
```

`docker-compose.yml` passes `LENDLOOP_WEBHOOK_SECRET`, `LENDLOOP_WRITEBACK_SECRET`,
and `CONVEX_HTTP_ACTIONS_URL` through to the container's environment (where
the workflow JSON's Code/HTTP Request nodes read them via `process.env` /
`{{$env...}}`) by reading them from this `.env` file, which is gitignored —
the actual secret values never touch a committed file or the exported
workflow JSON.

Open `http://localhost:5678`, log in with the basic-auth credentials, and:

1. **Settings → Import from File** (or drag-and-drop) each file in
   `n8n/workflows/`, starting with `03-error-workflow.json`.
2. Open `01-request-notification.json` and `02-overdue-reminders.json`,
   go to **Workflow Settings → Error Workflow**, and select the imported
   error workflow (this replaces the `SET_AFTER_IMPORTING_...` placeholder
   string that was only there because workflow IDs are assigned at import
   time and can't be known ahead of time).
3. Activate `01-request-notification.json` and `02-overdue-reminders.json`.
4. Copy the webhook's production URL (Webhook node → "Production URL") into
   Convex's `N8N_WEBHOOK_URL` if it differs from the placeholder above.
5. (Optional) Swap the mock `Set` notification/alert nodes for real Email/
   Slack/Discord nodes using n8n's Credentials UI — see the inline notes on
   those nodes in the JSON for exactly which fields to map.

---

## 6. Environment variables reference

| Variable | Where it's set | Used by |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk client SDK |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk server SDK (middleware) |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` (auto, by `convex dev`) | Convex React client |
| `CLERK_JWT_ISSUER_DOMAIN` | `npx convex env set` | `convex/auth.config.ts` |
| `CLERK_WEBHOOK_SECRET` | `npx convex env set` | `convex/http.ts` Clerk webhook handler |
| `N8N_WEBHOOK_URL` | `npx convex env set` | `convex/notifications.ts` outbound call |
| `N8N_WEBHOOK_SECRET` | `npx convex env set` | signs Convex→n8n calls; verified by n8n's Code node |
| `N8N_WRITEBACK_SECRET` | `npx convex env set` | verifies n8n→Convex calls |
| `LENDLOOP_WEBHOOK_SECRET` | n8n env (same value as `N8N_WEBHOOK_SECRET`) | n8n's "Verify HMAC Signature" node |
| `LENDLOOP_WRITEBACK_SECRET` | n8n env (same value as `N8N_WRITEBACK_SECRET`) | n8n's "Sign GET/POST" nodes |
| `CONVEX_HTTP_ACTIONS_URL` | n8n env | n8n's HTTP Request nodes (`https://<deployment>.convex.site`) |
| `N8N_BASIC_AUTH_USER` / `_PASSWORD` | `n8n/.env` | n8n's own login |

---

## 7. What's a stub / needs your own accounts

Everything is implemented end to end except what genuinely requires
credentials only you can create:

- Clerk publishable/secret keys (`.env.example` has clear
  `pk_test_REPLACE_ME` / `sk_test_REPLACE_ME` placeholders).
- A Convex deployment (`npx convex dev` creates one under your account).
- An n8n instance (self-hosted via the included `docker-compose.yml`, or
  n8n Cloud if you prefer — same workflow JSON imports either way).
- Real notification credentials (email/Slack/Discord) if you want actual
  messages instead of the mock `Set` nodes — fully optional for grading,
  the mock nodes make both workflows runnable with zero external
  dependencies, with inline notes on exactly what to swap in.

Nothing in the application logic (RBAC, HMAC signing/verification,
idempotency, the UI) is a stub — see `BUILD-SUMMARY.md` for the full
checklist.

---

## 8. What I'd change for production

- **Real admin provisioning.** Right now the first signup becomes admin —
  fine for a local demo, wrong for production. I'd either hardcode a list
  of admin emails checked at webhook-sync time, or add a one-time setup
  script/Convex dashboard mutation, so "who's admin" isn't a race.
- **Real notification channels + delivery tracking.** Swap the mock `Set`
  nodes for a transactional email provider (Postmark/SES) or Slack, and
  track delivery status (bounced/opened) back into `automationEvents`
  instead of just "sent to n8n successfully."
- **Rate limiting** on the public `tools.publicList` query and on the
  Convex HTTP endpoints, so neither can be used to scrape data or hammer
  the backend.
- **Secrets manager.** Convex env vars and n8n Credentials are fine for a
  take-home; in production I'd use a real secrets manager (e.g. Doppler,
  AWS Secrets Manager) with rotation, and rotate `N8N_WEBHOOK_SECRET`/
  `N8N_WRITEBACK_SECRET` on a schedule (both signing schemes already
  support multiple valid signatures during rotation the same way Clerk's
  svix verification does, with a small code change to check an array of
  secrets instead of one).
- **Monitoring/alerting.** The n8n error workflow currently just logs; I'd
  wire it to PagerDuty/Slack for real on-call visibility, and add a Convex
  dashboard/alert on `automationEvents` rows with `kind` ending in
  `_failed` exceeding a threshold.
- **Database indexes/pagination.** Current queries (`tools.list`,
  `loans.myRequests`, etc.) `.collect()` whole tables/indexes, which is
  fine at a neighborhood's scale but wouldn't be fine at a city's. I'd add
  cursor-based pagination (Convex's `paginate()`) once listing counts grow,
  and reconsider the `by_category`/`by_status` indexes as access patterns
  harden.
- **Overlap-checking at scale.** `loans.request`'s overlap check scans all
  approved loans for a tool; fine for a tool with a handful of loans,
  worth revisiting (e.g. a date-range index) if a tool model changes to
  "popular shared equipment library" scale.
- **Stricter CSP / security headers** on the Next.js app, and moving
  Clerk's publishable key exposure review (it's meant to be public, but
  I'd double check Clerk's latest guidance before shipping).
- **Known residual `npm audit` findings:** `postcss` nested inside Next's
  own build tooling (fixed only by a Next 16 major upgrade) and `ws`/
  `@stablelib/ed25519` pulled in transitively by Convex/Clerk's own
  dependencies — none reachable from this app's own code paths, but I'd
  track Next 16 and dependency updates rather than leave them indefinitely.

---

## 9. Project layout

```
app/                    Next.js App Router pages
  page.tsx              Public landing page (tool list, tagline, sign-in)
  app/                  Authenticated routes (middleware-protected)
    page.tsx            Browse tools + filter + request-to-borrow
    list-tool/          List a new tool
    my-listings/        Edit/delete your own listings
    my-requests/         Your borrow requests (cancel / mark returned)
    incoming-requests/  Requests on your tools (approve/decline/mark returned)
    admin/              Admin-only: trusted lender, remove any listing, all loans
components/             Nav, EnsureUser (user provisioning)
lib/format.ts           Shared label/date-formatting helpers
convex/
  schema.ts             Data model
  lib/auth.ts           requireUser / requireAdmin / assertOwnerOrAdmin
  lib/hmac.ts           Shared HMAC sign/verify (Web Crypto)
  tools.ts, loans.ts    Public + authenticated functions (RBAC enforced here)
  users.ts              User profile + admin user-management functions
  loansInternal.ts      Internal queries/mutations used by notifications.ts & http.ts
  usersInternal.ts      Internal mutation used by the Clerk webhook
  notifications.ts      "use node" action: signs + POSTs to n8n, with retries
  http.ts               HTTP actions: Clerk webhook, overdue-loans GET, reminder-writeback POST
  auth.config.ts         Clerk JWT wiring for Convex
n8n/
  docker-compose.yml
  workflows/01-request-notification.json
  workflows/02-overdue-reminders.json
  workflows/03-error-workflow.json
BUILD-SUMMARY.md        What's done vs. what needs your credentials
```
