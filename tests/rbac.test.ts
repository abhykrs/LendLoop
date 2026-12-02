import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import { ADMIN, ALICE, BOB, MALLORY, inDays, setup, today } from "./setup";


describe("public access", () => {
  test("anonymous visitors see only name + category of available tools", async () => {
    const { t } = await setup();
    const list = await t.query(api.tools.listPublic, {});
    expect(list).toHaveLength(1);
    expect(Object.keys(list[0]).sort()).toEqual(["_id", "category", "name"]);
  });

  test("anonymous visitors can't browse, list or mutate", async () => {
    const { t, drill } = await setup();
    await expect(t.query(api.tools.browse, {})).rejects.toThrow();
    await expect(t.query(api.loans.myRequests, {})).rejects.toThrow();
    await expect(
      t.mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(2) }),
    ).rejects.toThrow();
  });

  test("tools out on loan disappear from the public list", async () => {
    const { t, as, drill } = await setup();
    const loanId = await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: today(), endDate: inDays(2) });
    await as(ALICE).mutation(api.loans.approve, { loanId });
    expect(await t.query(api.tools.listPublic, {})).toHaveLength(0);
  });
});

describe("listings", () => {
  test("only the owner can edit a listing (admins can't either)", async () => {
    const { as, drill } = await setup();
    const edit = { toolId: drill, name: "Hacked", category: "Other" as const, condition: "Worn" as const, description: "" };
    await expect(as(MALLORY).mutation(api.tools.update, edit)).rejects.toThrow(/own listings/);
    await expect(as(ADMIN).mutation(api.tools.update, edit)).rejects.toThrow(/own listings/);
    await as(ALICE).mutation(api.tools.update, { ...edit, name: "Drill v2" });
  });

  test("another user can't remove a listing; an admin can", async () => {
    const { as, drill } = await setup();
    await expect(as(MALLORY).mutation(api.tools.remove, { toolId: drill })).rejects.toThrow(/own items/);
    await as(ADMIN).mutation(api.tools.remove, { toolId: drill });
    expect(await as(BOB).query(api.tools.browse, {})).toHaveLength(0);
  });

  test("removing a listing declines its open requests", async () => {
    const { as, drill } = await setup();
    await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(2) });
    await as(ALICE).mutation(api.tools.remove, { toolId: drill });
    const [req] = await as(BOB).query(api.loans.myRequests, {});
    expect(req.status).toBe("declined");
  });

  test("input is validated server-side", async () => {
    const { as } = await setup();
    await expect(
      as(BOB).mutation(api.tools.create, { name: "   ", category: "Garden", condition: "Good", description: "" }),
    ).rejects.toThrow(/name is required/);
    await expect(
      as(BOB).mutation(api.tools.create, { name: "x".repeat(81), category: "Garden", condition: "Good", description: "" }),
    ).rejects.toThrow(/at most 80/);
  });
});

describe("borrowing", () => {
  test("can't borrow your own tool", async () => {
    const { as, drill } = await setup();
    await expect(
      as(ALICE).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(2) }),
    ).rejects.toThrow(/own tool/);
  });

  test("date rules: no past start, end >= start, max 30 days", async () => {
    const { as, drill } = await setup();
    const req = (startDate: string, endDate: string) =>
      as(BOB).mutation(api.loans.request, { toolId: drill, startDate, endDate });
    await expect(req(inDays(-1), inDays(1))).rejects.toThrow(/past/);
    await expect(req(inDays(3), inDays(2))).rejects.toThrow(/on or after/);
    await expect(req(inDays(1), inDays(31))).rejects.toThrow(/at most 30/);
    await expect(req("2026-13-01", "2026-13-02")).rejects.toThrow(/YYYY-MM-DD/);
  });

  test("only the lender can approve/decline/return: not the borrower, a stranger or an admin", async () => {
    const { as, drill } = await setup();
    const loanId = await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(3) });
    for (const p of [BOB, MALLORY, ADMIN]) {
      await expect(as(p).mutation(api.loans.approve, { loanId })).rejects.toThrow(/Not your request/);
      await expect(as(p).mutation(api.loans.decline, { loanId })).rejects.toThrow(/Not your request/);
    }
    await as(ALICE).mutation(api.loans.approve, { loanId });
    await expect(as(BOB).mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/Not your request/);
    await as(ALICE).mutation(api.loans.markReturned, { loanId });
    await expect(as(ALICE).mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/already returned/);
  });

  test("only the borrower can cancel their own pending request", async () => {
    const { as, drill } = await setup();
    const loanId = await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(2) });
    for (const p of [ALICE, MALLORY, ADMIN]) {
      await expect(as(p).mutation(api.loans.cancel, { loanId })).rejects.toThrow(/Not your request/);
    }
    await as(BOB).mutation(api.loans.cancel, { loanId });
    expect((await as(ALICE).query(api.loans.incoming, {}))[0].status).toBe("cancelled");
    await expect(as(ALICE).mutation(api.loans.approve, { loanId })).rejects.toThrow(/already cancelled/);
  });

  test("overlapping bookings are rejected on request and on approval", async () => {
    const { as, drill } = await setup();
    const a = await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(5) });
    const b = await as(MALLORY).mutation(api.loans.request, { toolId: drill, startDate: inDays(4), endDate: inDays(6) });
    await as(ALICE).mutation(api.loans.approve, { loanId: a });
    await expect(as(ALICE).mutation(api.loans.approve, { loanId: b })).rejects.toThrow(/Already lent out/);
    await expect(
      as(MALLORY).mutation(api.loans.request, { toolId: drill, startDate: inDays(5), endDate: inDays(7) }),
    ).rejects.toThrow(/pending request|Already lent out/);
  });

  test("contact email is revealed to the counterparty only after approval", async () => {
    const { as, drill } = await setup();
    const loanId = await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(2) });
    let [incoming] = await as(ALICE).query(api.loans.incoming, {});
    expect(incoming.borrower).toEqual({ name: "Bob", trustedLender: false, email: undefined });
    await as(ALICE).mutation(api.loans.approve, { loanId });
    [incoming] = await as(ALICE).query(api.loans.incoming, {});
    expect(incoming.borrower?.email).toBe(BOB.email);
    expect(await as(MALLORY).query(api.loans.incoming, {})).toHaveLength(0);
  });
});

describe("admin", () => {
  test("admin-only functions reject regular users", async () => {
    const { as, ids } = await setup();
    await expect(as(BOB).query(api.loans.all, {})).rejects.toThrow(/Admins only/);
    await expect(as(BOB).query(api.users.listAll, {})).rejects.toThrow(/Admins only/);
    await expect(as(BOB).query(api.automation.recentFailures, {})).rejects.toThrow(/Admins only/);
    await expect(
      as(BOB).mutation(api.users.setTrustedLender, { userId: ids.bob, trusted: true }),
    ).rejects.toThrow(/Admins only/);
  });

  test("admin role comes from ADMIN_EMAILS, and admins can mark trusted lenders", async () => {
    const { as, ids } = await setup();
    expect((await as(ADMIN).query(api.users.me, {}))?.role).toBe("admin");
    expect((await as(BOB).query(api.users.me, {}))?.role).toBe("user");
    await as(ADMIN).mutation(api.users.setTrustedLender, { userId: ids.alice, trusted: true });
    const [tool] = await as(BOB).query(api.tools.browse, {});
    expect(tool.owner).toEqual({ name: "Alice", trustedLender: true });
  });

  test("unverified emails never get admin", async () => {
    const { t } = await setup();
    const sneaky = t.withIdentity({ subject: "user_x", name: "X", email: ADMIN.email, emailVerified: false });
    await sneaky.mutation(api.users.store, {});
    expect((await sneaky.query(api.users.me, {}))?.role).toBe("user");
  });

  test("admin can see every loan", async () => {
    const { as, drill } = await setup();
    await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(2) });
    expect(await as(ADMIN).query(api.loans.all, {})).toHaveLength(1);
  });
});

