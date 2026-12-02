import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * RBAC lives here, not in the UI. Every public query/mutation that touches
 * private data starts with one of these helpers; the UI only hides buttons
 * the server would reject anyway.
 */

type Ctx = QueryCtx | MutationCtx;

export function appError(code: "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "INVALID" | "CONFLICT", message: string) {
  return new ConvexError({ code, message });
}

/** The signed-in user's row, or null if signed out / not yet synced. */
export async function getCurrentUser(ctx: Ctx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
}

export async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
  const user = await getCurrentUser(ctx);
  if (!user) throw appError("UNAUTHENTICATED", "Sign in to continue.");
  return user;
}

export async function requireAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw appError("FORBIDDEN", "Admins only.");
  return user;
}

/** Caller must own `ownerId`, or be an admin. Returns the caller. */
export async function requireOwnerOrAdmin(ctx: Ctx, ownerId: Id<"users">): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user._id !== ownerId && user.role !== "admin") {
    throw appError("FORBIDDEN", "You can only manage your own items.");
  }
  return user;
}

/** Caller must be exactly this user (no admin override). */
export async function requireSelf(ctx: Ctx, userId: Id<"users">): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user._id !== userId) throw appError("FORBIDDEN", "Not your request to act on.");
  return user;
}
