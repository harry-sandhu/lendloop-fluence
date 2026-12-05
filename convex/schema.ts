import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // One row per authenticated person. Populated by a Clerk webhook (user.created/
  // user.updated) handled in convex/http.ts, and lazily upserted on first
  // `users.ensureCurrentUser` call as a fallback so the app still works if the
  // webhook hasn't been wired up yet during local development.
  users: defineTable({
    clerkId: v.string(), // Clerk's `sub` / user id — the source of truth for identity.
    name: v.string(),
    email: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_clerkId", ["clerkId"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: v.union(
      v.literal("power_tools"),
      v.literal("garden"),
      v.literal("kitchen"),
      v.literal("camping"),
      v.literal("other"),
    ),
    condition: v.union(
      v.literal("new"),
      v.literal("good"),
      v.literal("fair"),
      v.literal("worn"),
    ),
    description: v.string(),
    // Denormalized so public/list queries don't need to join against loans.
    // Recomputed whenever a loan on this tool changes status.
    availability: v.union(v.literal("available"), v.literal("on_loan")),
    createdAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_category", ["category"])
    .index("by_availability", ["availability"]),

  loans: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    lenderId: v.id("users"), // denormalized copy of tools.ownerId at request time
    startDate: v.number(), // ms epoch, date-only semantics (midnight UTC)
    endDate: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("returned"),
      v.literal("cancelled"),
    ),
    requestedAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    // Automation bookkeeping (bonus: "Reminder sent 2 days ago").
    lastReminderAt: v.optional(v.number()),
    lastReminderStatus: v.optional(
      v.union(v.literal("sent"), v.literal("failed")),
    ),
    // Idempotency key n8n includes on writeback calls, e.g. `${loanId}:${dayBucket}`.
    // Stored so a retried write-back with the same key is a safe no-op.
    lastReminderKey: v.optional(v.string()),
  })
    .index("by_tool", ["toolId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_status", ["status"])
    .index("by_tool_and_status", ["toolId", "status"]),

  // Append-only log of outbound/inbound automation events, surfaced in the UI
  // as "Reminder sent 2 days ago" and used to debug webhook delivery.
  automationEvents: defineTable({
    loanId: v.optional(v.id("loans")),
    kind: v.union(
      v.literal("request_notification_sent"),
      v.literal("request_notification_failed"),
      v.literal("overdue_reminder_sent"),
      v.literal("overdue_reminder_failed"),
    ),
    detail: v.string(),
    createdAt: v.number(),
  }).index("by_loan", ["loanId"]),
});
