import { internalMutation } from "./_generated/server";
import { v } from "convex/values";

/**
 * Called only from convex/http.ts's Clerk webhook handler (user.created /
 * user.updated), after the Svix signature has been verified. Never exposed
 * to the client. First-ever user becomes admin, same bootstrap rule as
 * convex/users.ts's ensureCurrentUser fallback — the two paths agree so it
 * doesn't matter which one happens to run first in a given environment.
 */
export const upsertFromClerk = internalMutation({
  args: { clerkId: v.string(), name: v.string(), email: v.string() },
  handler: async (ctx, { clerkId, name, email }) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", clerkId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, { name, email });
      return existing._id;
    }
    const anyUser = await ctx.db.query("users").first();
    const role = anyUser ? "user" : "admin";
    return await ctx.db.insert("users", {
      clerkId,
      name,
      email,
      role,
      trustedLender: false,
      createdAt: Date.now(),
    });
  },
});
