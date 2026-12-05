import { QueryCtx, MutationCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";

/**
 * Central place for "who is calling, and what are they allowed to do".
 * Every mutation/query that touches non-public data should call
 * `requireUser` (or `requireAdmin`) rather than trusting any role/ownership
 * field passed in from the client. The UI may also hide buttons based on
 * role, but that is a convenience, not a security boundary — the real
 * enforcement lives here and is re-checked on every call.
 */

export class AuthError extends Error {
  code: "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND";
  constructor(code: "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND", message: string) {
    super(message);
    this.code = code;
  }
}

/** Resolve the Convex `users` row for the currently authenticated Clerk identity. */
export async function requireUser(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new AuthError("UNAUTHENTICATED", "Sign in required.");
  }
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
  if (!user) {
    // Identity is verified by Clerk, but our users table hasn't been
    // populated yet (webhook lag, or webhook not configured locally).
    // Callers that can write should use `ensureCurrentUser` first; read-only
    // callers surface this as "not provisioned yet".
    throw new AuthError(
      "NOT_FOUND",
      "User record not found yet. Call ensureCurrentUser or wait for the Clerk webhook to sync.",
    );
  }
  return user;
}

export async function requireAdmin(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") {
    throw new AuthError("FORBIDDEN", "Admin role required.");
  }
  return user;
}

/** Throws unless `user` is the admin, or `user._id === ownerId`. */
export function assertOwnerOrAdmin(
  user: Doc<"users">,
  ownerId: Id<"users">,
  action: string,
) {
  if (user.role === "admin") return;
  if (user._id === ownerId) return;
  throw new AuthError("FORBIDDEN", `Not allowed to ${action}.`);
}
