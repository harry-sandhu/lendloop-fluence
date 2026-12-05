import { mutation, query, QueryCtx, MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { Doc, Id } from "./_generated/dataModel";
import { requireUser, requireAdmin, assertOwnerOrAdmin, AuthError } from "./lib/auth";

interface EnrichedLoan {
  _id: Id<"loans">;
  toolId: Id<"tools">;
  toolName: string;
  borrowerName: string;
  lenderName: string;
  startDate: number;
  endDate: number;
  status: Doc<"loans">["status"];
  requestedAt: number;
  decidedAt: number | null;
  returnedAt: number | null;
  lastReminderAt: number | null;
  lastReminderStatus: Doc<"loans">["lastReminderStatus"] | null;
}

/** Schedule the fire-and-forget n8n notification after a loan mutation commits. */
function scheduleNotification(
  ctx: { scheduler: { runAfter: Function } },
  loanId: any,
  event: "created" | "approved" | "declined" | "returned" | "cancelled",
) {
  ctx.scheduler.runAfter(0, internal.notifications.notifyRequestEvent, {
    loanId,
    event,
  });
}

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.number(),
    endDate: v.number(),
  },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new AuthError("NOT_FOUND", "Tool not found.");

    if (tool.ownerId === user._id) {
      throw new Error("You cannot borrow your own tool.");
    }
    if (!(startDate < endDate)) {
      throw new Error("startDate must be before endDate.");
    }
    if (endDate < Date.now() - 24 * 60 * 60 * 1000) {
      throw new Error("endDate cannot be in the past.");
    }

    // Prevent requesting a tool that's already out on an approved loan
    // overlapping the requested window. (Admin bypass not needed here —
    // this is a data-integrity rule, not a permission.)
    const existing = await ctx.db
      .query("loans")
      .withIndex("by_tool_and_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
      .collect();
    const overlaps = existing.some(
      (l) => startDate < l.endDate && endDate > l.startDate,
    );
    if (overlaps) {
      throw new Error("This tool is already booked for an overlapping date range.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId,
      borrowerId: user._id,
      lenderId: tool.ownerId,
      startDate,
      endDate,
      status: "pending",
      requestedAt: Date.now(),
    });

    scheduleNotification(ctx, loanId, "created");
    return loanId;
  },
});

/** Borrower can cancel their own still-pending request. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new AuthError("NOT_FOUND", "Loan not found.");
    assertOwnerOrAdmin(user, loan.borrowerId, "cancel this request");
    if (loan.status !== "pending") {
      throw new Error("Only pending requests can be cancelled.");
    }
    await ctx.db.patch(loanId, { status: "cancelled", decidedAt: Date.now() });
    scheduleNotification(ctx, loanId, "cancelled");
  },
});

/**
 * Lender approves or declines a request on their own tool. Admins may act
 * on any loan (per spec: admin can "view all loans"; approving/declining is
 * conceptually a lender action, but an admin acting on behalf of a lender
 * to unblock a stuck request is reasonable and still fully audited).
 */
export const decide = mutation({
  args: {
    loanId: v.id("loans"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  handler: async (ctx, { loanId, decision }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new AuthError("NOT_FOUND", "Loan not found.");
    // Enforced in Convex, not just the UI: only the tool's lender or an
    // admin may approve/decline.
    assertOwnerOrAdmin(user, loan.lenderId, "decide on this request");
    if (loan.status !== "pending") {
      throw new Error("Only pending requests can be approved or declined.");
    }

    await ctx.db.patch(loanId, { status: decision, decidedAt: Date.now() });

    if (decision === "approved") {
      await ctx.db.patch(loan.toolId, { availability: "on_loan" });
      // Auto-decline any other still-pending requests that overlap this
      // now-approved window, so two people can't both think they got the tool.
      const others = await ctx.db
        .query("loans")
        .withIndex("by_tool_and_status", (q) =>
          q.eq("toolId", loan.toolId).eq("status", "pending"),
        )
        .collect();
      for (const other of others) {
        if (other._id === loanId) continue;
        const overlaps = loan.startDate < other.endDate && loan.endDate > other.startDate;
        if (overlaps) {
          await ctx.db.patch(other._id, { status: "declined", decidedAt: Date.now() });
          scheduleNotification(ctx, other._id, "declined");
        }
      }
    }

    scheduleNotification(ctx, loanId, decision);
  },
});

/**
 * Mark an approved loan as returned. Either the lender (their tool came
 * back) or the borrower (they returned it) may record this, or an admin.
 */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan) throw new AuthError("NOT_FOUND", "Loan not found.");
    const isParty =
      user._id === loan.lenderId || user._id === loan.borrowerId || user.role === "admin";
    if (!isParty) {
      throw new AuthError("FORBIDDEN", "Not allowed to mark this loan returned.");
    }
    if (loan.status !== "approved") {
      throw new Error("Only approved loans can be marked returned.");
    }
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await ctx.db.patch(loan.toolId, { availability: "available" });
    scheduleNotification(ctx, loanId, "returned");
  },
});

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .collect();
    return await enrich(ctx, loans);
  },
});

export const incomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", user._id))
      .collect();
    return await enrich(ctx, loans);
  },
});

/** Admin-only: every loan in the system, for oversight. */
export const allLoans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").collect();
    return await enrich(ctx, loans);
  },
});

async function enrich(
  ctx: QueryCtx | MutationCtx,
  loans: Doc<"loans">[],
): Promise<EnrichedLoan[]> {
  const toolCache = new Map<string, Doc<"tools"> | null>();
  const userCache = new Map<string, Doc<"users"> | null>();
  const results: EnrichedLoan[] = [];
  for (const loan of loans) {
    if (!toolCache.has(loan.toolId)) {
      toolCache.set(loan.toolId, await ctx.db.get(loan.toolId));
    }
    for (const id of [loan.borrowerId, loan.lenderId]) {
      if (!userCache.has(id)) {
        userCache.set(id, await ctx.db.get(id));
      }
    }
    const tool = toolCache.get(loan.toolId);
    const borrower = userCache.get(loan.borrowerId);
    const lender = userCache.get(loan.lenderId);
    results.push({
      _id: loan._id,
      toolId: loan.toolId,
      toolName: tool?.name ?? "(deleted tool)",
      borrowerName: borrower?.name ?? "Unknown",
      lenderName: lender?.name ?? "Unknown",
      startDate: loan.startDate,
      endDate: loan.endDate,
      status: loan.status,
      requestedAt: loan.requestedAt,
      decidedAt: loan.decidedAt ?? null,
      returnedAt: loan.returnedAt ?? null,
      lastReminderAt: loan.lastReminderAt ?? null,
      lastReminderStatus: loan.lastReminderStatus ?? null,
    });
  }
  return results.sort((a, b) => b.requestedAt - a.requestedAt);
}
