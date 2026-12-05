/**
 * Wires Convex's `ctx.auth.getUserIdentity()` up to Clerk JWTs.
 *
 * CLERK_JWT_ISSUER_DOMAIN is your Clerk instance's Frontend API URL, e.g.
 * https://your-app-name.clerk.accounts.dev — found in the Clerk dashboard
 * under "API Keys" or "Domains". Set it as a Convex env var:
 *   npx convex env set CLERK_JWT_ISSUER_DOMAIN "https://your-app.clerk.accounts.dev"
 *
 * You also need a Convex JWT template in the Clerk dashboard (JWT Templates
 * -> New template -> Convex) — Clerk ships a built-in "Convex" template for
 * exactly this. See README.md "Clerk + Convex wiring" for the full steps.
 */
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};
