import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireUser, assertOwnerOrAdmin, AuthError } from "./lib/auth";

const categoryValidator = v.union(
  v.literal("power_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("other"),
);

const conditionValidator = v.union(
  v.literal("new"),
  v.literal("good"),
  v.literal("fair"),
  v.literal("worn"),
);

/**
 * PUBLIC: read-only list for the unauthenticated landing page.
 * Deliberately returns only `name` and `category` (plus availability, which
 * is useful and not sensitive) — no owner id/name, no description, no
 * condition. This is the data-minimization boundary the posting asks for:
 * the public page should not leak who owns what.
 */
export const publicList = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").collect();
    return tools.map((t) => ({
      name: t.name,
      category: t.category,
      availability: t.availability,
    }));
  },
});

/** Authenticated: full tool list, optionally filtered by category. */
export const list = query({
  args: { category: v.optional(categoryValidator) },
  handler: async (ctx, { category }) => {
    await requireUser(ctx); // any signed-in user may browse all tools
    const tools = category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", category))
          .collect()
      : await ctx.db.query("tools").collect();

    const owners = new Map<string, { name: string; trustedLender: boolean }>();
    for (const t of tools) {
      if (!owners.has(t.ownerId)) {
        const owner = await ctx.db.get(t.ownerId);
        if (owner) {
          owners.set(t.ownerId, { name: owner.name, trustedLender: owner.trustedLender });
        }
      }
    }

    return tools.map((t) => ({
      _id: t._id,
      name: t.name,
      category: t.category,
      condition: t.condition,
      description: t.description,
      availability: t.availability,
      ownerName: owners.get(t.ownerId)?.name ?? "Unknown",
      ownerTrusted: owners.get(t.ownerId)?.trustedLender ?? false,
    }));
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    return await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .collect();
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const name = args.name.trim();
    const description = args.description.trim();
    if (name.length === 0 || name.length > 120) {
      throw new Error("Tool name must be 1-120 characters.");
    }
    if (description.length > 2000) {
      throw new Error("Description must be under 2000 characters.");
    }
    return await ctx.db.insert("tools", {
      ownerId: user._id,
      name,
      category: args.category,
      condition: args.condition,
      description,
      availability: "available",
      createdAt: Date.now(),
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool) throw new AuthError("NOT_FOUND", "Tool not found.");
    // RBAC enforced here, not just hidden in the UI: only the owner or an
    // admin may edit.
    assertOwnerOrAdmin(user, tool.ownerId, "edit this listing");
    const name = args.name.trim();
    const description = args.description.trim();
    if (name.length === 0 || name.length > 120) {
      throw new Error("Tool name must be 1-120 characters.");
    }
    await ctx.db.patch(args.toolId, {
      name,
      category: args.category,
      condition: args.condition,
      description,
    });
  },
});

/**
 * Delete a listing. Users may delete only their own; admins may remove any
 * listing (per spec: "admin: can remove any listing"). Blocked while a loan
 * on the tool is pending/approved so an in-flight borrow can't be orphaned.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new AuthError("NOT_FOUND", "Tool not found.");
    assertOwnerOrAdmin(user, tool.ownerId, "remove this listing");

    const activeLoans = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId))
      .filter((q) =>
        q.or(q.eq(q.field("status"), "pending"), q.eq(q.field("status"), "approved")),
      )
      .collect();
    if (activeLoans.length > 0) {
      throw new Error(
        "Cannot remove a listing with a pending or approved loan. Resolve those first.",
      );
    }
    await ctx.db.delete(toolId);
  },
});
