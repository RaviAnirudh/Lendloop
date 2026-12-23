import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { category, condition, eventType, loanStatus } from "./lib/validators";

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    // Soft delete, so loan history keeps pointing at something.
    deletedAt: v.optional(v.number()),
  })
    .index("by_owner", ["ownerId"])
    .index("by_deletedAt", ["deletedAt"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD
    endDate: v.string(), // YYYY-MM-DD, inclusive
    status: loanStatus,
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  // Transactional outbox: written in the same mutation as the loan change.
  events: defineTable({
    loanId: v.id("loans"),
    type: eventType,
    recipientId: v.id("users"),
    status: v.union(
      v.literal("pending"),
      v.literal("delivered"),
      v.literal("failed"),
    ),
    attempts: v.number(),
    nextAttemptAt: v.number(),
    lastError: v.optional(v.string()),
  })
    .index("by_status_next", ["status", "nextAttemptAt"])
    .index("by_loan", ["loanId"]),

  // Idempotency ledger: one row per notification or reminder, ever.
  deliveries: defineTable({
    key: v.string(),
    loanId: v.id("loans"),
    kind: v.union(v.literal("request"), v.literal("reminder")),
    status: v.union(
      v.literal("claimed"),
      v.literal("sent"),
      v.literal("failed"),
    ),
    claimedAt: v.number(),
    sentAt: v.optional(v.number()),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"]),

  automationErrors: defineTable({
    key: v.string(), // n8n execution id, for idempotency
    workflow: v.string(),
    node: v.string(),
    message: v.string(),
  }).index("by_key", ["key"]),
});
