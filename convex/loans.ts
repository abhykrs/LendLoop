import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { appError, requireAdmin, requireSelf, requireUser } from "./lib/auth";
import {
  MAX_BOOKING_AHEAD_DAYS,
  MAX_LOAN_DAYS,
  addDays,
  daysBetween,
  isIsoDate,
  rangesOverlap,
  todayUtc,
} from "./lib/dates";
import { firstName } from "./tools";
import type { LoanStatus } from "./lib/validators";

// ---------------------------------------------------------------- mutations

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, { toolId, startDate, endDate, note }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || !tool.active) throw appError("NOT_FOUND", "Listing not found.");
    if (tool.ownerId === me._id) throw appError("INVALID", "You can't borrow your own tool.");

    validateRange(startDate, endDate);
    const cleanNote = note?.trim().slice(0, 300) || undefined;

    const mine = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .collect();
    if (mine.some((l) => l.toolId === toolId && l.status === "requested")) {
      throw appError("CONFLICT", "You already have a pending request for this tool.");
    }
    await assertNoApprovedOverlap(ctx, toolId, startDate, endDate);

    const loanId = await ctx.db.insert("loans", {
      toolId,
      borrowerId: me._id,
      lenderId: tool.ownerId,
      startDate,
      endDate,
      status: "requested",
      note: cleanNote,
    });
    await notify(ctx, loanId, "requested");
    return loanId;
  },
});

/** Only the lender can decide; admins don't act on other people's tools. */
export const approve = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoan(ctx, loanId);
    await requireSelf(ctx, loan.lenderId);
    assertStatus(loan, "requested");
    const tool = await ctx.db.get(loan.toolId);
    if (!tool || !tool.active) throw appError("CONFLICT", "This listing has been removed.");
    if (loan.endDate < todayUtc()) throw appError("CONFLICT", "The requested dates have already passed.");
    await assertNoApprovedOverlap(ctx, loan.toolId, loan.startDate, loan.endDate);

    await ctx.db.patch(loanId, { status: "approved", decidedAt: Date.now() });
    await notify(ctx, loanId, "approved");
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoan(ctx, loanId);
    await requireSelf(ctx, loan.lenderId);
    assertStatus(loan, "requested");
    await ctx.db.patch(loanId, { status: "declined", decidedAt: Date.now() });
    await notify(ctx, loanId, "declined");
  },
});

/** Only the borrower can withdraw their own pending request. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoan(ctx, loanId);
    await requireSelf(ctx, loan.borrowerId);
    assertStatus(loan, "requested");
    await ctx.db.patch(loanId, { status: "cancelled", decidedAt: Date.now() });
    await notify(ctx, loanId, "cancelled");
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await loadLoan(ctx, loanId);
    await requireSelf(ctx, loan.lenderId);
    assertStatus(loan, "approved");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await notify(ctx, loanId, "returned");
  },
});

// ------------------------------------------------------------------ queries

/** Loans I asked for. */
export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .order("desc")
      .collect();
    return Promise.all(loans.map((l) => toView(ctx, l, "borrower")));
  },
});

/** Requests on my tools. */
export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_lender", (q) => q.eq("lenderId", me._id))
      .order("desc")
      .collect();
    return Promise.all(loans.map((l) => toView(ctx, l, "lender")));
  },
});

export const all = query({
  args: { status: v.optional(v.string()) },
  handler: async (ctx, { status }) => {
    await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").order("desc").take(500);
    const filtered = status ? loans.filter((l) => l.status === status) : loans;
    return Promise.all(filtered.map((l) => toView(ctx, l, "admin")));
  },
});

// ------------------------------------------------------------------ helpers

function validateRange(startDate: string, endDate: string) {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) throw appError("INVALID", "Dates must be YYYY-MM-DD.");
  const today = todayUtc();
  if (startDate < today) throw appError("INVALID", "Start date can't be in the past.");
  if (endDate < startDate) throw appError("INVALID", "End date must be on or after the start date.");
  if (daysBetween(startDate, endDate) + 1 > MAX_LOAN_DAYS) {
    throw appError("INVALID", `Loans can be at most ${MAX_LOAN_DAYS} days.`);
  }
  if (startDate > addDays(today, MAX_BOOKING_AHEAD_DAYS)) {
    throw appError("INVALID", `You can book at most ${MAX_BOOKING_AHEAD_DAYS} days ahead.`);
  }
}

async function assertNoApprovedOverlap(ctx: QueryCtx, toolId: Id<"tools">, start: string, end: string) {
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
  // An approved loan whose end date has passed but isn't returned still blocks
  // the tool: treat its end as "open" until the lender marks it returned.
  const today = todayUtc();
  const clash = approved.find((l) => rangesOverlap(start, end, l.startDate, l.endDate < today ? "9999-12-31" : l.endDate));
  if (clash) {
    throw appError("CONFLICT", `Already lent out ${clash.startDate} to ${clash.endDate}. Pick other dates.`);
  }
}

async function loadLoan(ctx: QueryCtx, loanId: Id<"loans">) {
  const loan = await ctx.db.get(loanId);
  if (!loan) throw appError("NOT_FOUND", "Loan not found.");
  return loan;
}

function assertStatus(loan: Doc<"loans">, expected: LoanStatus) {
  if (loan.status !== expected) {
    throw appError("CONFLICT", `This request is already ${loan.status}.`);
  }
}

/** Fan-out to n8n happens after commit, via the scheduler (see notify.ts). */
async function notify(ctx: MutationCtx, loanId: Id<"loans">, status: LoanStatus) {
  await ctx.scheduler.runAfter(0, internal.notify.loanEvent, { loanId, status, attempt: 1 });
}

type Viewer = "borrower" | "lender" | "admin";

/**
 * Shapes a loan for a given viewer. Data minimization: the counterparty is
 * shown by first name only; their email is revealed only once a loan is
 * approved (needed to arrange pick-up) and only to the two parties. Admins
 * see full names but not emails here.
 */
async function toView(ctx: QueryCtx, loan: Doc<"loans">, viewer: Viewer) {
  const [tool, borrower, lender] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.borrowerId),
    ctx.db.get(loan.lenderId),
  ]);
  const today = todayUtc();
  const revealContact = loan.status === "approved" && viewer !== "admin";
  const person = (u: Doc<"users"> | null) => ({
    name: viewer === "admin" ? (u?.name ?? "Unknown") : firstName(u?.name),
    trustedLender: u?.trustedLender ?? false,
    email: revealContact ? u?.email : undefined,
  });

  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
    .order("desc")
    .take(20);

  return {
    _id: loan._id,
    _creationTime: loan._creationTime,
    tool: { _id: loan.toolId, name: tool?.name ?? "Removed tool", category: tool?.category, active: tool?.active ?? false },
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    note: viewer === "borrower" || viewer === "lender" ? loan.note : undefined,
    overdue: loan.status === "approved" && loan.endDate < today,
    borrower: viewer === "borrower" ? null : person(borrower),
    lender: viewer === "lender" ? null : person(lender),
    activity: events.map((e) => ({
      type: e.type,
      outcome: e.outcome,
      at: e.at,
      // Raw error detail is for admins only.
      detail: viewer === "admin" ? e.detail : undefined,
      label: describeEvent(e),
    })),
  };
}

function describeEvent(e: Doc<"automationEvents">): string {
  const verb = e.outcome === "sent" ? "sent" : e.outcome === "failed" ? "failed" : "skipped";
  if (e.type === "reminder") return `Overdue reminder ${verb}`;
  if (e.type === "notification") {
    const what = e.idempotencyKey.split(":")[1] ?? "update";
    return `Notification (${what}) ${verb}`;
  }
  return "Automation error";
}
