// @vitest-environment node
//
// Runs the JavaScript embedded in the exported n8n workflow JSON (exactly what
// n8n will execute) against the Convex HMAC implementation, in both directions.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { canonicalJson, sign, verify } from "../convex/lib/hmac";

const require_ = createRequire(import.meta.url);
const SECRET = "test-secret";
const ENV = { LENDLOOP_HMAC_SECRET: SECRET, CONVEX_SITE_URL: "http://convex.test/" };

type Wf = { nodes: { name: string; type: string; parameters: Record<string, any>; settings?: unknown }[]; settings: Record<string, string> };
const load = (file: string): Wf => JSON.parse(readFileSync(join(__dirname, "..", "n8n", "workflows", file), "utf8"));
const notify = load("loan-event-notification.json");
const reminders = load("overdue-reminders.json");
const errors = load("error-handler.json");

/** Executes a Code node with minimal n8n globals. */
function run(wf: Wf, nodeName: string, input: unknown, opts: { env?: Record<string, string>; staticData?: Record<string, any> } = {}) {
  const node = wf.nodes.find((n) => n.name === nodeName);
  if (!node) throw new Error(`node ${nodeName} not found`);
  const items = [{ json: input }];
  const staticData = opts.staticData ?? {};
  const fn = new Function("$input", "$json", "$env", "$getWorkflowStaticData", "require", "console", node.parameters.jsCode);
  const quiet = { log() {}, warn() {}, error() {} };
  return fn({ first: () => items[0], all: () => items }, input, opts.env ?? ENV, () => staticData, require_, quiet);
}

const event = {
  event: "loan.requested",
  idempotencyKey: "notify:abc:requested",
  loanId: "abc",
  status: "requested",
  tool: "Cordless drill",
  startDate: "2026-12-10",
  endDate: "2026-12-12",
  recipient: { firstName: "Alice", email: "alice@example.com" },
  counterpartyFirstName: "Bob",
  link: "http://localhost:3000/incoming",
};

async function signedDelivery(body: object, secret = SECRET, ts?: number) {
  const raw = canonicalJson(body);
  const s = await sign(secret, "loan-event", raw, ts);
  // n8n lower-cases header names and gives us the parsed JSON body.
  return { headers: { "x-lendloop-timestamp": s.timestamp, "x-lendloop-signature": s.signature }, body: JSON.parse(raw) };
}

describe("Convex -> n8n: webhook signature verification", () => {
  test("accepts a payload signed by Convex", async () => {
    const [out] = run(notify, "Verify HMAC signature", await signedDelivery(event));
    expect(out.json).toEqual({ valid: true, event });
  });

  test("rejects tampered body, wrong key, stale timestamp, missing headers", async () => {
    const tampered = await signedDelivery(event);
    tampered.body.recipient.email = "attacker@evil.test";
    expect(run(notify, "Verify HMAC signature", tampered)[0].json.valid).toBe(false);
    expect(run(notify, "Verify HMAC signature", await signedDelivery(event, "wrong"))[0].json.valid).toBe(false);
    const stale = await signedDelivery(event, SECRET, Math.floor(Date.now() / 1000) - 3600);
    expect(run(notify, "Verify HMAC signature", stale)[0].json.valid).toBe(false);
    expect(run(notify, "Verify HMAC signature", { headers: {}, body: event })[0].json.valid).toBe(false);
  });

  test("fails loudly if the secret isn't configured", async () => {
    expect(() => run(notify, "Verify HMAC signature", {}, { env: {} })).toThrow(/LENDLOOP_HMAC_SECRET/);
  });
});

describe("n8n notification pipeline", () => {
  test("dedupes on idempotency key only after successful delivery", () => {
    const staticData = {};
    expect(run(notify, "Dedupe by idempotency key", { valid: true, event }, { staticData })[0].json.duplicate).toBe(false);
    const [msg] = run(notify, "Compose message", { event });
    expect(msg.json).toMatchObject({ to: "alice@example.com", subject: "LendLoop: New borrow request" });
    expect(msg.json.text).toContain("Bob would like to borrow your Cordless drill");
    run(notify, "Remember key", msg.json, { staticData });
    expect(run(notify, "Dedupe by idempotency key", { valid: true, event }, { staticData })[0].json.duplicate).toBe(true);
  });

  test("has messages for every loan status and errors on unknown ones", () => {
    for (const s of ["requested", "approved", "declined", "returned", "cancelled"]) {
      expect(run(notify, "Compose message", { event: { ...event, event: `loan.${s}` } })[0].json.text).toBeTruthy();
    }
    expect(() => run(notify, "Compose message", { event: { ...event, event: "loan.weird" } })).toThrow();
  });
});

describe("n8n -> Convex: signed requests", () => {
  test("overdue-loans GET signature verifies in Convex", async () => {
    const [out] = run(reminders, "Sign request", {});
    expect(out.json.url).toBe("http://convex.test/n8n/overdue-loans");
    const h = out.json.headers;
    expect(await verify(SECRET, "overdue-loans", "", h["X-LendLoop-Timestamp"], h["X-LendLoop-Signature"])).toEqual({ ok: true });
  });

  test("reminder write-back body + signature verify in Convex, and failures are reported not swallowed", async () => {
    const loan = { loanId: "L1", idempotencyKey: "reminder:L1:2026-12-03", reminderDate: "2026-12-03", tool: "Ladder", endDate: "2026-12-01", daysOverdue: 2, borrower: { firstName: "Bob", email: "bob@example.com" }, lenderFirstName: "Alice" };
    const sent = run(reminders, "Send reminder (mock: log)", loan);
    expect(sent.json.outcome).toBe("sent");
    const failed = run(reminders, "Send reminder (mock: log)", { ...loan, borrower: { firstName: "Bob", email: "" } });
    expect(failed.json).toMatchObject({ outcome: "failed", detail: "no valid borrower email" });

    const signed = run(reminders, "Sign write-back", sent.json);
    expect(JSON.parse(signed.json.body)).toEqual({ loanId: "L1", reminderDate: "2026-12-03", idempotencyKey: "reminder:L1:2026-12-03", outcome: "sent" });
    const h = signed.json.headers;
    expect(await verify(SECRET, "reminder-status", signed.json.body, h["X-LendLoop-Timestamp"], h["X-LendLoop-Signature"])).toEqual({ ok: true });
    // A signature for this endpoint can't be replayed against another one.
    expect((await verify(SECRET, "workflow-error", signed.json.body, h["X-LendLoop-Timestamp"], h["X-LendLoop-Signature"])).ok).toBe(false);
  });

  test("error handler builds a signed report from an Error Trigger payload", async () => {
    const [out] = run(errors, "Build signed report", {
      execution: { id: "991", lastNodeExecuted: "GET overdue loans", error: { message: "connect ECONNREFUSED" } },
      workflow: { id: "LLoverdueRemind1", name: "LendLoop - Daily overdue reminders" },
    });
    expect(JSON.parse(out.json.body)).toEqual({
      executionId: "991",
      workflow: "LendLoop - Daily overdue reminders",
      node: "GET overdue loans",
      message: "connect ECONNREFUSED",
    });
    const h = out.json.headers;
    expect(await verify(SECRET, "workflow-error", out.json.body, h["X-LendLoop-Timestamp"], h["X-LendLoop-Signature"])).toEqual({ ok: true });
  });
});

describe("exported workflow hygiene", () => {
  const all = [notify, reminders, errors];

  test("no secrets or credentials in the exported JSON", () => {
    const text = JSON.stringify(all);
    expect(text).not.toContain(SECRET);
    expect(text).not.toMatch(/"credentials"\s*:/);
    expect(text).toContain("$env.LENDLOOP_HMAC_SECRET");
  });

  test("both business workflows route failures to the error workflow; HTTP calls retry", () => {
    expect(notify.settings.errorWorkflow).toBe("LLerrorHandler01");
    expect(reminders.settings.errorWorkflow).toBe("LLerrorHandler01");
    const http = all.flatMap((w) => w.nodes).filter((n) => n.type === "n8n-nodes-base.httpRequest");
    expect(http.length).toBeGreaterThanOrEqual(3);
    for (const n of http) expect(n).toMatchObject({ retryOnFail: true, maxTries: 3 });
  });
});
