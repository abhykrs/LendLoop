import { v } from "convex/values";

// Single source of truth for enums, shared by the schema, Convex functions and
// the Next.js UI (imported as plain arrays from ./constants).
export const CATEGORIES = [
  "Power tools",
  "Hand tools",
  "Garden",
  "Kitchen",
  "Camping",
  "Ladders",
  "Cleaning",
  "Automotive",
  "Painting",
  "Other",
] as const;

export const CONDITIONS = ["New", "Good", "Fair", "Worn"] as const;

export const LOAN_STATUSES = ["requested", "approved", "declined", "returned", "cancelled"] as const;

export type Category = (typeof CATEGORIES)[number];
export type Condition = (typeof CONDITIONS)[number];
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const toolCategory = v.union(
  v.literal("Power tools"),
  v.literal("Hand tools"),
  v.literal("Garden"),
  v.literal("Kitchen"),
  v.literal("Camping"),
  v.literal("Ladders"),
  v.literal("Cleaning"),
  v.literal("Automotive"),
  v.literal("Painting"),
  v.literal("Other"),
);

export const toolCondition = v.union(
  v.literal("New"),
  v.literal("Good"),
  v.literal("Fair"),
  v.literal("Worn"),
);

export const loanStatus = v.union(
  v.literal("requested"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
  v.literal("cancelled"), // withdrawn by the borrower before a decision
);

export const role = v.union(v.literal("admin"), v.literal("user"));

export const automationEventType = v.union(
  v.literal("notification"), // Convex -> n8n loan event webhook
  v.literal("reminder"), // n8n overdue reminder write-back
  v.literal("workflow_error"), // n8n error workflow write-back
);

export const automationOutcome = v.union(
  v.literal("sent"),
  v.literal("failed"),
  v.literal("skipped"),
);
