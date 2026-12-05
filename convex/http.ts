import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { verifySignedRequest } from "./lib/hmac";

const http = httpRouter();

/**
 * n8n's "overdue reminders" workflow (requirement #2, step 1): a daily cron
 * in n8n calls this endpoint to fetch loans that are overdue. GET, but still
 * signed — this response contains borrower emails, so we don't want it
 * callable by anyone who finds the URL. n8n signs an empty body with the
 * shared N8N_WRITEBACK_SECRET; Convex verifies the same way it verifies the
 * write-back endpoint below (symmetric: whoever calls Convex signs).
 */
http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.N8N_WRITEBACK_SECRET;
    if (!secret) {
      return jsonResponse({ error: "server misconfigured: N8N_WRITEBACK_SECRET not set" }, 500);
    }
    const signature = request.headers.get("X-LendLoop-Signature");
    const timestamp = request.headers.get("X-LendLoop-Timestamp");
    const verification = await verifySignedRequest(secret, "", signature, timestamp);
    if (!verification.ok) {
      return jsonResponse({ error: `unauthorized: ${verification.reason}` }, 401);
    }

    const overdue = await ctx.runQuery(internal.loansInternal.getOverdueLoans, {});
    return jsonResponse({ overdueLoans: overdue });
  }),
});

/**
 * n8n's "overdue reminders" workflow (requirement #2, step 2): writes back
 * "reminder sent" (or "failed") status after notifying a borrower.
 *
 * Security: verifies an HMAC signature over the raw body using the shared
 * N8N_WRITEBACK_SECRET (same secret n8n uses for the GET endpoint above —
 * it's one secret for "calls coming from n8n into Convex").
 *
 * Idempotency: the caller supplies `reminderKey`, expected to be stable
 * per (loan, day) e.g. `${loanId}:${yyyy-mm-dd}`. convex/loansInternal.ts's
 * recordReminderWriteback is a no-op if that exact key was already
 * recorded, so n8n retrying a timed-out write-back (or Convex's own retry
 * logic) never creates duplicate reminder records or duplicate
 * automationEvents rows.
 */
http.route({
  path: "/n8n/reminder-writeback",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.N8N_WRITEBACK_SECRET;
    if (!secret) {
      return jsonResponse({ error: "server misconfigured: N8N_WRITEBACK_SECRET not set" }, 500);
    }
    const bodyText = await request.text();
    const signature = request.headers.get("X-LendLoop-Signature");
    const timestamp = request.headers.get("X-LendLoop-Timestamp");
    const verification = await verifySignedRequest(secret, bodyText, signature, timestamp);
    if (!verification.ok) {
      return jsonResponse({ error: `unauthorized: ${verification.reason}` }, 401);
    }

    let payload: { loanId?: string; reminderKey?: string; status?: "sent" | "failed" };
    try {
      payload = JSON.parse(bodyText);
    } catch {
      return jsonResponse({ error: "invalid JSON body" }, 400);
    }
    if (!payload.loanId || !payload.reminderKey || !payload.status) {
      return jsonResponse(
        { error: "loanId, reminderKey, and status are required" },
        400,
      );
    }
    if (payload.status !== "sent" && payload.status !== "failed") {
      return jsonResponse({ error: "status must be 'sent' or 'failed'" }, 400);
    }

    const result = await ctx.runMutation(internal.loansInternal.recordReminderWriteback, {
      loanId: payload.loanId as any,
      reminderKey: payload.reminderKey,
      status: payload.status,
    });
    if (!result.ok) {
      return jsonResponse({ error: (result as any).reason ?? "write-back failed" }, 404);
    }
    return jsonResponse({ ok: true, idempotent: result.idempotent ?? false });
  }),
});

/**
 * Clerk webhook (user.created / user.updated) — keeps convex `users` in
 * sync with Clerk as the identity source of truth, so name/email/role
 * provisioning doesn't rely on the client ever calling ensureCurrentUser.
 *
 * Verifies Clerk's Svix-style signature (HMAC-SHA256 over
 * `${svix-id}.${svix-timestamp}.${body}`, base64, keyed with the webhook
 * secret's payload after stripping the "whsec_" prefix and base64-decoding
 * it) using the Web Crypto API — this file runs in Convex's default
 * (non-Node) runtime, so node:crypto isn't available here; see
 * convex/lib/hmac.ts for why Web Crypto is used project-wide for this.
 * crypto.subtle.verify does the comparison in constant time.
 */
http.route({
  path: "/clerk/webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.CLERK_WEBHOOK_SECRET;
    if (!secret) {
      return jsonResponse({ error: "server misconfigured: CLERK_WEBHOOK_SECRET not set" }, 500);
    }
    const bodyText = await request.text();
    const svixId = request.headers.get("svix-id");
    const svixTimestamp = request.headers.get("svix-timestamp");
    const svixSignature = request.headers.get("svix-signature");
    if (!svixId || !svixTimestamp || !svixSignature) {
      return jsonResponse({ error: "missing svix headers" }, 400);
    }

    const valid = await verifySvixSignature(
      secret,
      `${svixId}.${svixTimestamp}.${bodyText}`,
      svixSignature,
    );
    if (!valid) {
      return jsonResponse({ error: "invalid svix signature" }, 401);
    }

    const event = JSON.parse(bodyText);
    if (event.type === "user.created" || event.type === "user.updated") {
      const data = event.data;
      const email =
        data.email_addresses?.find((e: any) => e.id === data.primary_email_address_id)
          ?.email_address ?? data.email_addresses?.[0]?.email_address ?? "";
      const name =
        [data.first_name, data.last_name].filter(Boolean).join(" ").trim() || email || "Neighbor";
      await ctx.runMutation(internal.usersInternal.upsertFromClerk, {
        clerkId: data.id,
        name,
        email,
      });
    }

    return jsonResponse({ ok: true });
  }),
});

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function verifySvixSignature(
  whsecSecret: string,
  signedContent: string,
  svixSignatureHeader: string,
): Promise<boolean> {
  const secretBytes = base64ToBytes(whsecSecret.replace(/^whsec_/, ""));
  // Cast needed because TS's lib.dom.d.ts types Uint8Array's backing buffer
  // as the broader ArrayBufferLike while BufferSource expects ArrayBuffer
  // specifically -- a TS/lib typing mismatch, not a real runtime concern.
  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const data = new TextEncoder().encode(signedContent);
  // Header format: "v1,<base64sig> v1,<base64sig> ..." (Clerk may send
  // multiple signatures during secret rotation) — accept if any match.
  const candidates = svixSignatureHeader
    .split(" ")
    .map((s) => s.split(",")[1])
    .filter((s): s is string => Boolean(s));

  for (const candidate of candidates) {
    try {
      const ok = await crypto.subtle.verify(
        "HMAC",
        key,
        base64ToBytes(candidate) as BufferSource,
        data,
      );
      if (ok) return true;
    } catch {
      // malformed candidate, ignore and keep checking others
    }
  }
  return false;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export default http;
