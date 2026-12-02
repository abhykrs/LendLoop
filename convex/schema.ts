import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  automationEventType,
  automationOutcome,
  loanStatus,
  role,
  toolCategory,
  toolCondition,
} from "./lib/validators";

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    name: v.string(),
    email: v.string(),
    role: role,
    trustedLender: v.boolean(),
  })
    .index("by_clerkId", ["clerkId"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: toolCategory,
    condition: toolCondition,
    description: v.string(),
    // Soft delete: removed listings keep their loan history intact.
    active: v.boolean(),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_owner", ["ownerId"])
    .index("by_active_category", ["active", "category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    lenderId: v.id("users"),
    // ISO calendar dates (YYYY-MM-DD), inclusive on both ends.
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
    note: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_lender", ["lenderId"])
    .index("by_status_endDate", ["status", "endDate"]),

  // Audit trail of everything the automation layer did. `idempotencyKey` is
  // unique by construction: every insert goes through recordEvent(), which
  // checks the index inside the same serializable mutation.
  automationEvents: defineTable({
    loanId: v.optional(v.id("loans")),
    type: automationEventType,
    outcome: automationOutcome,
    idempotencyKey: v.string(),
    detail: v.optional(v.string()),
    at: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"])
    .index("by_outcome", ["outcome"]),
});
