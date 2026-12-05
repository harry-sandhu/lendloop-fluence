import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";

/**
 * Internal (non-public) helpers used by the notification action
 * (convex/notifications.ts) and by HTTP actions (convex/http.ts). These are
 * not reachable from the client — only from other Convex functions — which
 * is how we let the webhook-signing action read loan/user details without
 * exposing a public query that leaks emails.
 */

export const getLoanNotificationPayload = internalQuery({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan) return null;
    const [tool, borrower, lender] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.borrowerId),
      ctx.db.get(loan.lenderId),
    ]);
    if (!tool || !borrower || !lender) return null;
    return {
      loanId: loan._id,
      status: loan.status,
      startDate: loan.startDate,
      endDate: loan.endDate,
      toolName: tool.name,
      borrowerName: borrower.name,
      borrowerEmail: borrower.email,
      lenderName: lender.name,
      lenderEmail: lender.email,
    };
  },
});

export const logAutomationEvent = internalMutation({
  args: {
    loanId: v.optional(v.id("loans")),
    kind: v.union(
      v.literal("request_notification_sent"),
      v.literal("request_notification_failed"),
      v.literal("overdue_reminder_sent"),
      v.literal("overdue_reminder_failed"),
    ),
    detail: v.string(),
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("automationEvents", { ...args, createdAt: Date.now() });
  },
});

export const getOverdueLoans = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const approved = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();
    const overdue = approved.filter((l) => l.endDate < now);
    const results = [];
    for (const loan of overdue) {
      const [tool, borrower] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
      ]);
      if (!tool || !borrower) continue;
      results.push({
        loanId: loan._id,
        toolName: tool.name,
        borrowerName: borrower.name,
        borrowerEmail: borrower.email,
        endDate: loan.endDate,
        daysOverdue: Math.floor((now - loan.endDate) / (1000 * 60 * 60 * 24)),
        lastReminderAt: loan.lastReminderAt ?? null,
        lastReminderKey: loan.lastReminderKey ?? null,
      });
    }
    return results;
  },
});

export const recordReminderWriteback = internalMutation({
  args: {
    loanId: v.id("loans"),
    reminderKey: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
  },
  handler: async (ctx, { loanId, reminderKey, status }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan) {
      return { ok: false, reason: "loan not found" };
    }
    // Idempotency: if we've already recorded this exact reminderKey, this is
    // a retried write-back (e.g. n8n re-ran after a timeout) — do nothing
    // and report success so the caller doesn't retry forever.
    if (loan.lastReminderKey === reminderKey) {
      return { ok: true, idempotent: true };
    }
    await ctx.db.patch(loanId, {
      lastReminderAt: Date.now(),
      lastReminderStatus: status,
      lastReminderKey: reminderKey,
    });
    await ctx.db.insert("automationEvents", {
      loanId,
      kind: status === "sent" ? "overdue_reminder_sent" : "overdue_reminder_failed",
      detail: `reminderKey=${reminderKey}`,
      createdAt: Date.now(),
    });
    return { ok: true, idempotent: false };
  },
});
