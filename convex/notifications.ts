"use node";

import { internalAction } from "./_generated/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { signPayload } from "./lib/hmac";

/**
 * Fires the "request notification" n8n workflow (requirement #1).
 * Scheduled (fire-and-forget, via ctx.scheduler.runAfter) from
 * convex/loans.ts whenever a loan is created or changes status, so the
 * mutation that changed the loan commits immediately and the HTTP call to
 * n8n happens afterward, off the mutation's critical path.
 *
 * Only the fields n8n actually needs to notify someone are sent — no full
 * user objects, no internal ids beyond the loan id (data minimization, per
 * the posting's security-mindedness ask).
 */
export const notifyRequestEvent = internalAction({
  args: {
    loanId: v.id("loans"),
    event: v.union(
      v.literal("created"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("returned"),
      v.literal("cancelled"),
    ),
  },
  handler: async (ctx, { loanId, event }) => {
    const webhookUrl = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!webhookUrl || !secret) {
      await ctx.runMutation(internal.loansInternal.logAutomationEvent, {
        loanId,
        kind: "request_notification_failed",
        detail: "N8N_WEBHOOK_URL or N8N_WEBHOOK_SECRET not configured",
      });
      return;
    }

    const details = await ctx.runQuery(
      internal.loansInternal.getLoanNotificationPayload,
      { loanId },
    );
    if (!details) {
      await ctx.runMutation(internal.loansInternal.logAutomationEvent, {
        loanId,
        kind: "request_notification_failed",
        detail: "loan/tool/user lookup failed",
      });
      return;
    }

    // Minimal payload: only what the notification workflow needs to decide
    // who to notify and what to say. No raw user ids beyond the loan id.
    const payload = {
      event,
      loanId: details.loanId,
      toolName: details.toolName,
      startDate: details.startDate,
      endDate: details.endDate,
      borrowerName: details.borrowerName,
      borrowerEmail: details.borrowerEmail,
      lenderName: details.lenderName,
      lenderEmail: details.lenderEmail,
    };
    const body = JSON.stringify(payload);
    const timestamp = Date.now();
    const signature = await signPayload(secret, body, timestamp);

    const MAX_ATTEMPTS = 3;
    let lastError = "";
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const res = await fetch(webhookUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-LendLoop-Signature": signature,
            "X-LendLoop-Timestamp": String(timestamp),
          },
          body,
        });
        if (res.ok) {
          await ctx.runMutation(internal.loansInternal.logAutomationEvent, {
            loanId,
            kind: "request_notification_sent",
            detail: `event=${event} attempt=${attempt} status=${res.status}`,
          });
          return;
        }
        lastError = `HTTP ${res.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
      // Simple backoff between retries; n8n also has its own retry/error
      // workflow on the receiving side, this covers transient network
      // failures reaching n8n at all.
      if (attempt < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, attempt * 500));
      }
    }

    await ctx.runMutation(internal.loansInternal.logAutomationEvent, {
      loanId,
      kind: "request_notification_failed",
      detail: `event=${event} after ${MAX_ATTEMPTS} attempts: ${lastError}`,
    });
  },
});
