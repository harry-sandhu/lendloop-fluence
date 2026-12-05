import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireAdmin, requireUser, AuthError } from "./lib/auth";

/**
 * Lazily provisions a `users` row for the signed-in Clerk identity.
 * The primary path for populating `users` is the Clerk webhook in
 * convex/http.ts (user.created/user.updated), which is the source of truth
 * for name/email. This mutation is a fallback so the app still works end to
 * end before the webhook is wired up, and a safe no-op once it has run
 * (it never demotes an existing admin or touches `trustedLender`).
 *
 * The very first user ever created is made `admin` so there's at least one
 * admin account to work with locally; every subsequent signup is `user`.
 * This is a reasonable bootstrap default for a take-home/demo; see README
 * for how you'd handle admin provisioning in production.
 */
export const ensureCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new AuthError("UNAUTHENTICATED", "Sign in required.");
    }
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (existing) return existing._id;

    const anyUser = await ctx.db.query("users").first();
    const role = anyUser ? "user" : "admin";

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      name: identity.name ?? identity.email ?? "Neighbor",
      email: identity.email ?? "",
      role,
      trustedLender: false,
      createdAt: Date.now(),
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();
    return user ?? null;
  },
});

/** Admin-only: list all users, for the "mark as Trusted Lender" admin tool. */
export const listAll = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await ctx.db.query("users").collect();
  },
});

/** Admin-only: toggle a lender's "Trusted Lender" badge. */
export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    const target = await ctx.db.get(userId);
    if (!target) throw new AuthError("NOT_FOUND", "User not found.");
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});

/** Admin-only: promote/demote a user's role. */
export const setRole = mutation({
  args: { userId: v.id("users"), role: v.union(v.literal("admin"), v.literal("user")) },
  handler: async (ctx, { userId, role }) => {
    const admin = await requireAdmin(ctx);
    const target = await ctx.db.get(userId);
    if (!target) throw new AuthError("NOT_FOUND", "User not found.");
    if (target._id === admin._id && role === "user") {
      throw new AuthError("FORBIDDEN", "Cannot demote yourself.");
    }
    await ctx.db.patch(userId, { role });
  },
});
