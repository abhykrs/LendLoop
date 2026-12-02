import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { reminderKey } from "../convex/automation";
import { canonicalJson, sign, verify } from "../convex/lib/hmac";
import { ALICE, BOB, inDays, setup, today } from "./setup";

describe("hmac", () => {
  test("canonical JSON sorts keys recursively and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { z: 1, y: 2 }], c: undefined } })).toBe('{"a":{"d":[1,{"y":2,"z":1}]},"b":1}');
  });

  test("verify accepts fresh, rejects tampered / stale / wrong scope / wrong key", async () => {
    const now = 1_800_000_000;
    const { timestamp, signature } = await sign("s3cret", "loan-event", "{}", now);
    expect(await verify("s3cret", "loan-event", "{}", timestamp, signature, now + 10)).toEqual({ ok: true });
    expect((await verify("s3cret", "loan-event", "{ }", timestamp, signature, now)).ok).toBe(false);
    expect((await verify("s3cret", "loan-event", "{}", timestamp, signature, now + 301)).ok).toBe(false);
    expect((await verify("s3cret", "overdue-loans", "{}", timestamp, signature, now)).ok).toBe(false);
    expect((await verify("other", "loan-event", "{}", timestamp, signature, now)).ok).toBe(false);
    expect((await verify("", "loan-event", "{}", timestamp, signature, now)).ok).toBe(false);
  });
});

describe("loan event notifications", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete process.env.N8N_LOAN_EVENT_WEBHOOK_URL;
    delete process.env.LENDLOOP_HMAC_SECRET;
  });

  test("sends a signed, minimal payload to the lender and records it on the loan", async () => {
    process.env.N8N_LOAN_EVENT_WEBHOOK_URL = "https://n8n.test/webhook/lendloop-loan-event";
    process.env.LENDLOOP_HMAC_SECRET = "s3cret";
    const calls: { headers: Record<string, string>; body: string }[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      calls.push({ headers: init.headers as Record<string, string>, body: init.body as string });
      return new Response("ok", { status: 200 });
    });

    const { t, as, drill } = await setup();
    await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(calls).toHaveLength(1);
    const payload = JSON.parse(calls[0].body);
    expect(payload.recipient).toEqual({ firstName: "Alice", email: ALICE.email });
    expect(payload.counterpartyFirstName).toBe("Bob");
    expect(JSON.stringify(payload)).not.toContain(BOB.email); // borrower email not shared
    const h = calls[0].headers;
    expect(
      await verify("s3cret", "loan-event", calls[0].body, h["X-LendLoop-Timestamp"], h["X-LendLoop-Signature"]),
    ).toEqual({ ok: true });

    const [loan] = await as(ALICE).query(api.loans.incoming, {});
    expect(loan.activity[0]).toMatchObject({ type: "notification", outcome: "sent" });
  });

  test("retries transient failures with backoff, then records a visible failure", async () => {
    process.env.N8N_LOAN_EVENT_WEBHOOK_URL = "https://n8n.test/hook";
    process.env.LENDLOOP_HMAC_SECRET = "s3cret";
    let n = 0;
    vi.stubGlobal("fetch", async () => {
      n++;
      return new Response("down", { status: 503 });
    });
    const { t, as, drill } = await setup();
    await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(n).toBe(5);
    const [loan] = await as(ALICE).query(api.loans.incoming, {});
    expect(loan.activity[0]).toMatchObject({ type: "notification", outcome: "failed" });
  });

  test("does not retry permanent 4xx failures (e.g. signature rejected)", async () => {
    process.env.N8N_LOAN_EVENT_WEBHOOK_URL = "https://n8n.test/hook";
    process.env.LENDLOOP_HMAC_SECRET = "s3cret";
    let n = 0;
    vi.stubGlobal("fetch", async () => {
      n++;
      return new Response("no", { status: 401 });
    });
    const { t, as, drill } = await setup();
    await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(n).toBe(1);
  });

  test("records 'skipped' when automation isn't configured", async () => {
    const { t, as, drill } = await setup();
    await as(BOB).mutation(api.loans.request, { toolId: drill, startDate: inDays(1), endDate: inDays(2) });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [loan] = await as(BOB).query(api.loans.myRequests, {});
    expect(loan.activity[0]).toMatchObject({ outcome: "skipped" });
  });
});

describe("overdue reminders", () => {
  async function overdueLoan() {
    const ctx = await setup();
    const loanId = await ctx.as(BOB).mutation(api.loans.request, {
      toolId: ctx.drill,
      startDate: today(),
      endDate: inDays(1),
    });
    await ctx.as(ALICE).mutation(api.loans.approve, { loanId });
    // Time-travel the loan into the past instead of faking the clock.
    await ctx.t.run((db) => db.db.patch(loanId, { startDate: inDays(-5), endDate: inDays(-2) }));
    return { ...ctx, loanId };
  }

  test("overdue query returns borrower contact + idempotency key, nothing else personal", async () => {
    const { t, loanId } = await overdueLoan();
    const [row] = await t.query(internal.automation.overdueLoans, { today: today() });
    expect(row).toMatchObject({
      loanId,
      idempotencyKey: reminderKey(loanId, today()),
      daysOverdue: 2,
      borrower: { firstName: "Bob", email: BOB.email },
    });
    expect(JSON.stringify(row)).not.toContain(ALICE.email);
  });

  test("write-back is idempotent and stops same-day re-reminders", async () => {
    const { t, as, loanId } = await overdueLoan();
    const args = { loanId, reminderDate: today(), idempotencyKey: reminderKey(loanId, today()), outcome: "sent" as const };
    expect(await t.mutation(internal.automation.recordReminder, args)).toEqual({ ok: true, duplicate: false });
    expect(await t.mutation(internal.automation.recordReminder, args)).toEqual({ ok: true, duplicate: true });
    expect(await t.query(internal.automation.overdueLoans, { today: today() })).toHaveLength(0);

    const [loan] = await as(BOB).query(api.loans.myRequests, {});
    expect(loan.overdue).toBe(true);
    expect(loan.activity.filter((a) => a.type === "reminder")).toHaveLength(1);
  });

  test("a failed attempt can be followed by a successful retry the same day", async () => {
    const { t, loanId } = await overdueLoan();
    const base = { loanId, reminderDate: today(), idempotencyKey: reminderKey(loanId, today()) };
    await t.mutation(internal.automation.recordReminder, { ...base, outcome: "failed", detail: "SMTP 451" });
    expect(await t.query(internal.automation.overdueLoans, { today: today() })).toHaveLength(1);
    await t.mutation(internal.automation.recordReminder, { ...base, outcome: "sent" });
    expect(await t.query(internal.automation.overdueLoans, { today: today() })).toHaveLength(0);
  });

  test("write-back rejects a key that doesn't match the loan/date", async () => {
    const { t, loanId } = await overdueLoan();
    const res = await t.mutation(internal.automation.recordReminder, {
      loanId,
      reminderDate: today(),
      idempotencyKey: reminderKey(loanId, "2020-01-01"),
      outcome: "sent",
    });
    expect(res.ok).toBe(false);
  });
});
