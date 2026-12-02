import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { appError, requireOwnerOrAdmin, requireUser } from "./lib/auth";
import { todayUtc } from "./lib/dates";
import { toolCategory, toolCondition } from "./lib/validators";

const LIMITS = { name: 80, description: 1000 };

function cleanText(value: string, field: keyof typeof LIMITS, required: boolean): string {
  const s =
    field === "name"
      ? value.trim().replace(/\s+/g, " ")
      : value.trim().replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n");
  if (required && !s) throw appError("INVALID", `${field} is required.`);
  if (s.length > LIMITS[field]) throw appError("INVALID", `${field} must be at most ${LIMITS[field]} characters.`);
  return s;
}

async function approvedLoans(ctx: QueryCtx, toolId: Id<"tools">) {
  return ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
}

/**
 * A tool is "on loan" from the start date of an approved loan until the lender
 * marks it returned (so overdue tools stay unavailable). Approved loans that
 * haven't started yet are reported as upcoming bookings.
 */
export async function availabilityOf(ctx: QueryCtx, toolId: Id<"tools">, today: string) {
  const loans = await approvedLoans(ctx, toolId);
  const current = loans.find((l) => l.startDate <= today);
  const upcoming = loans
    .filter((l) => l.startDate > today)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .map((l) => ({ startDate: l.startDate, endDate: l.endDate }));
  return current
    ? { status: "on_loan" as const, until: current.endDate, overdue: current.endDate < today, upcoming }
    : { status: "available" as const, upcoming };
}

/**
 * PUBLIC (no auth). Data minimization: only name + category of tools that are
 * available right now. No owner, condition, description or ids beyond the doc id.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const today = todayUtc();
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_active_category", (q) => q.eq("active", true))
      .collect();
    const out: { _id: Id<"tools">; name: string; category: string }[] = [];
    for (const t of tools) {
      const a = await availabilityOf(ctx, t._id, today);
      if (a.status === "available") out.push({ _id: t._id, name: t.name, category: t.category });
    }
    return out.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  },
});

/** Signed-in browse view: all active tools with availability, optional category filter. */
export const browse = query({
  args: { category: v.optional(toolCategory) },
  handler: async (ctx, { category }) => {
    const me = await requireUser(ctx);
    const today = todayUtc();
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_active_category", (q) =>
        category ? q.eq("active", true).eq("category", category) : q.eq("active", true),
      )
      .collect();

    const myOpenRequests = new Set(
      (
        await ctx.db
          .query("loans")
          .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
          .collect()
      )
        .filter((l) => l.status === "requested")
        .map((l) => l.toolId),
    );

    const owners = new Map<Id<"users">, Doc<"users"> | null>();
    const rows = await Promise.all(
      tools.map(async (t) => {
        if (!owners.has(t.ownerId)) owners.set(t.ownerId, await ctx.db.get(t.ownerId));
        const owner = owners.get(t.ownerId);
        return {
          _id: t._id,
          name: t.name,
          category: t.category,
          condition: t.condition,
          description: t.description,
          // Borrowers see the lender's first name + trust badge, never their email.
          owner: { name: firstName(owner?.name), trustedLender: owner?.trustedLender ?? false },
          isMine: t.ownerId === me._id,
          hasOpenRequest: myOpenRequests.has(t._id),
          availability: await availabilityOf(ctx, t._id, today),
        };
      }),
    );
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const today = todayUtc();
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .collect();
    return Promise.all(
      tools
        .filter((t) => t.active)
        .map(async (t) => {
          const pending = await ctx.db
            .query("loans")
            .withIndex("by_tool_status", (q) => q.eq("toolId", t._id).eq("status", "requested"))
            .collect();
          return {
            _id: t._id,
            name: t.name,
            category: t.category,
            condition: t.condition,
            description: t.description,
            pendingRequests: pending.length,
            availability: await availabilityOf(ctx, t._id, today),
          };
        }),
    );
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: toolCategory,
    condition: toolCondition,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const active = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .collect();
    if (active.filter((t) => t.active).length >= 50) throw appError("INVALID", "Listing limit reached (50).");
    return ctx.db.insert("tools", {
      ownerId: me._id,
      name: cleanText(args.name, "name", true),
      category: args.category,
      condition: args.condition,
      description: cleanText(args.description, "description", false),
      active: true,
    });
  },
});

async function loadActiveTool(ctx: QueryCtx, toolId: Id<"tools">) {
  const tool = await ctx.db.get(toolId);
  if (!tool || !tool.active) throw appError("NOT_FOUND", "Listing not found.");
  return tool;
}

/** Owners edit their own listings. Admins moderate by removing, not editing. */
export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: toolCategory,
    condition: toolCondition,
    description: v.string(),
  },
  handler: async (ctx, { toolId, ...fields }) => {
    const tool = await loadActiveTool(ctx, toolId);
    const me = await requireUser(ctx);
    if (tool.ownerId !== me._id) throw appError("FORBIDDEN", "You can only edit your own listings.");
    await ctx.db.patch(toolId, {
      name: cleanText(fields.name, "name", true),
      category: fields.category,
      condition: fields.condition,
      description: cleanText(fields.description, "description", false),
    });
  },
});

/**
 * Owner or admin. Soft-deletes the listing and declines its open requests
 * (borrowers are notified). Owners can't pull a tool that is currently lent
 * out; admins can (moderation), and the loan record is kept either way.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const tool = await loadActiveTool(ctx, toolId);
    const me = await requireOwnerOrAdmin(ctx, tool.ownerId);
    const availability = await availabilityOf(ctx, toolId, todayUtc());
    if (availability.status === "on_loan" && me.role !== "admin") {
      throw appError("CONFLICT", "This tool is currently lent out. Mark it returned first.");
    }
    await ctx.db.patch(toolId, { active: false, removedBy: me._id });
    await declineOpenRequests(ctx, toolId);
  },
});

async function declineOpenRequests(ctx: MutationCtx, toolId: Id<"tools">) {
  const open = await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "requested"))
    .collect();
  for (const loan of open) {
    await ctx.db.patch(loan._id, { status: "declined", decidedAt: Date.now(), note: "Listing was removed." });
    await ctx.scheduler.runAfter(0, internal.notify.loanEvent, { loanId: loan._id, status: "declined", attempt: 1 });
  }
}

export function firstName(name: string | undefined): string {
  return (name ?? "Neighbor").trim().split(/\s+/)[0] || "Neighbor";
}
