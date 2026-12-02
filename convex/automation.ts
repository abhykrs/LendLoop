import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, query, type MutationCtx } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { daysBetween, isIsoDate } from "./lib/dates";
import { automationOutcome, loanStatus } from "./lib/validators";
import { firstName } from "./tools";

/**
 * Everything the automation layer reads or writes goes through these internal
 * functions. They are not callable from the browser; only notify.ts (action)
 * and http.ts (HMAC-verified endpoints) use them.
 */

// --------------------------------------------------------- idempotent writes

export async function recordEvent(
  ctx: MutationCtx,
  e: {
    loanId?: Id<"loans">;
    type: Doc<"automationEvents">["type"];
    outcome: Doc<"automationEvents">["outcome"];
    idempotencyKey: string;
    detail?: string;
  },
): Promise<{ duplicate: boolean; id: Id<"automationEvents"> }> {
  // Mutations are serializable transactions, so check-then-insert is atomic:
  // two concurrent write-backs with the same key can't both insert.
  const existing = await ctx.db
    .query("automationEvents")
    .withIndex("by_key", (q) => q.eq("idempotencyKey", e.idempotencyKey))
    .unique();
  if (existing) return { duplicate: true, id: existing._id };
  const id = await ctx.db.insert("automationEvents", {
    ...e,
    detail: e.detail?.slice(0, 500),
    at: Date.now(),
  });
  return { duplicate: false, id };
}

export const notificationKey = (loanId: string, status: string) => `notify:${loanId}:${status}`;
export const reminderKey = (loanId: string, date: string) => `reminder:${loanId}:${date}`;

// ------------------------------------------------- loan-event notifications

/**
 * Minimal payload for n8n: who to tell (first name + email of the ONE
 * relevant person), which tool, which dates, what happened. No ids of users,
 * no counterparty email, no descriptions or notes.
 */
export const notificationPayload = internalQuery({
  args: { loanId: v.id("loans"), status: loanStatus },
  handler: async (ctx, { loanId, status }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan) return null;
    const [tool, borrower, lender] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.borrowerId),
      ctx.db.get(loan.lenderId),
    ]);
    // New/cancelled request -> tell the lender. Decisions/returns -> tell the borrower.
    const toLender = status === "requested" || status === "cancelled";
    const recipient = toLender ? lender : borrower;
    const counterparty = toLender ? borrower : lender;
    if (!recipient?.email) return null;
    const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
    return {
      event: `loan.${status}`,
      idempotencyKey: notificationKey(loanId, status),
      loanId,
      status,
      tool: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
      recipient: { firstName: firstName(recipient.name), email: recipient.email },
      counterpartyFirstName: firstName(counterparty?.name),
      link: appUrl ? `${appUrl}${toLender ? "/incoming" : "/requests"}` : undefined,
    };
  },
});

export const recordNotification = internalMutation({
  args: { loanId: v.id("loans"), status: loanStatus, outcome: automationOutcome, detail: v.optional(v.string()) },
  handler: async (ctx, { loanId, status, outcome, detail }) =>
    recordEvent(ctx, {
      loanId,
      type: "notification",
      outcome,
      // One record per (loan, status transition). Each transition happens once,
      // so this is a natural idempotency key that n8n can dedupe on too.
      idempotencyKey: notificationKey(loanId, status),
      detail,
    }),
});

// --------------------------------------------------------- overdue reminders

export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) => q.eq("status", "approved").lt("endDate", today))
      .collect();

    const out = [];
    for (const loan of loans) {
      const key = reminderKey(loan._id, today);
      // Skip loans already successfully reminded today (n8n re-runs are safe).
      const sent = await ctx.db
        .query("automationEvents")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", `${key}:sent`))
        .unique();
      if (sent) continue;
      const [tool, borrower, lender] = await Promise.all([
        ctx.db.get(loan.toolId),
        ctx.db.get(loan.borrowerId),
        ctx.db.get(loan.lenderId),
      ]);
      if (!borrower?.email) continue;
      out.push({
        loanId: loan._id,
        idempotencyKey: key,
        reminderDate: today,
        tool: tool?.name ?? "a tool",
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, today),
        borrower: { firstName: firstName(borrower.name), email: borrower.email },
        lenderFirstName: firstName(lender?.name),
      });
    }
    return out;
  },
});

/**
 * Write-back from the reminder workflow. Idempotent: replaying the same
 * (loan, date, outcome) returns {duplicate: true} and writes nothing.
 * A "failed" followed by a later "sent" for the same day is allowed (retry).
 */
export const recordReminder = internalMutation({
  args: {
    loanId: v.string(),
    reminderDate: v.string(),
    idempotencyKey: v.string(),
    outcome: v.union(v.literal("sent"), v.literal("failed")),
    detail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    if (!loanId || !(await ctx.db.get(loanId))) return { ok: false as const, error: "unknown loan" };
    if (!isIsoDate(args.reminderDate)) return { ok: false as const, error: "bad reminderDate" };
    if (args.idempotencyKey !== reminderKey(loanId, args.reminderDate)) {
      return { ok: false as const, error: "idempotencyKey does not match loan/date" };
    }
    const res = await recordEvent(ctx, {
      loanId,
      type: "reminder",
      outcome: args.outcome,
      idempotencyKey: `${args.idempotencyKey}:${args.outcome}`,
      detail: args.detail,
    });
    return { ok: true as const, duplicate: res.duplicate };
  },
});

export const recordWorkflowError = internalMutation({
  args: {
    executionId: v.string(),
    workflow: v.string(),
    node: v.optional(v.string()),
    message: v.string(),
    loanId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const loanId = args.loanId ? (ctx.db.normalizeId("loans", args.loanId) ?? undefined) : undefined;
    const res = await recordEvent(ctx, {
      loanId,
      type: "workflow_error",
      outcome: "failed",
      idempotencyKey: `n8n-error:${args.executionId}`,
      detail: `${args.workflow}${args.node ? ` / ${args.node}` : ""}: ${args.message}`,
    });
    return { ok: true as const, duplicate: res.duplicate };
  },
});

// --------------------------------------------------------------- admin view

export const recentFailures = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const failed = await ctx.db
      .query("automationEvents")
      .withIndex("by_outcome", (q) => q.eq("outcome", "failed"))
      .order("desc")
      .take(50);
    return failed.map((e) => ({ _id: e._id, loanId: e.loanId, type: e.type, at: e.at, detail: e.detail }));
  },
});
