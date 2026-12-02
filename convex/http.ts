import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { MAX_SKEW_SECONDS, SIGNATURE_HEADER, TIMESTAMP_HEADER, verify, type Scope } from "./lib/hmac";
import { todayUtc } from "./lib/dates";

/**
 * Endpoints called by n8n. Every request must carry a fresh HMAC signature
 * (see lib/hmac.ts). Failures return a generic 401; the real reason is only
 * logged server-side so probing the endpoint teaches an attacker nothing.
 */

const MAX_BODY_BYTES = 16 * 1024;

const json = (status: number, data: unknown) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

async function authenticate(
  request: Request,
  scope: Scope,
): Promise<{ ok: true; body: string } | { ok: false; response: Response }> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) return { ok: false, response: json(413, { error: "payload too large" }) };
  const body = request.method === "GET" ? "" : await request.text();
  if (body.length > MAX_BODY_BYTES) return { ok: false, response: json(413, { error: "payload too large" }) };

  const result = await verify(
    process.env.LENDLOOP_HMAC_SECRET ?? "",
    scope,
    body,
    request.headers.get(TIMESTAMP_HEADER),
    request.headers.get(SIGNATURE_HEADER),
  );
  if (!result.ok) {
    console.warn(`[http] rejected ${scope}: ${result.reason}`);
    return { ok: false, response: json(401, { error: "unauthorized" }) };
  }
  return { ok: true, body };
}

function parse(body: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(body);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

const str = (v: unknown, max = 200) => (typeof v === "string" && v.length <= max ? v : undefined);

async function handle(fn: () => Promise<Response>) {
  try {
    return await fn();
  } catch (err) {
    console.error("[http] handler error", err);
    // 5xx tells n8n to retry; never echo internals.
    return json(500, { error: "internal error" });
  }
}

const http = httpRouter();

/** n8n daily job: list loans to remind today. */
http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(request, "overdue-loans");
    if (!auth.ok) return auth.response;
    return handle(async () => {
      const today = todayUtc();
      const loans = await ctx.runQuery(internal.automation.overdueLoans, { today });
      return json(200, { date: today, count: loans.length, loans });
    });
  }),
});

/** n8n write-back after attempting a reminder. Idempotent. */
http.route({
  path: "/n8n/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(request, "reminder-status");
    if (!auth.ok) return auth.response;
    return handle(async () => {
      const b = parse(auth.body);
      const loanId = str(b?.loanId, 64);
      const reminderDate = str(b?.reminderDate, 10);
      const idempotencyKey = str(b?.idempotencyKey, 120);
      const outcome = b?.outcome === "sent" || b?.outcome === "failed" ? b.outcome : undefined;
      if (!loanId || !reminderDate || !idempotencyKey || !outcome) {
        return json(400, { error: "expected {loanId, reminderDate, idempotencyKey, outcome: sent|failed}" });
      }
      const res = await ctx.runMutation(internal.automation.recordReminder, {
        loanId,
        reminderDate,
        idempotencyKey,
        outcome,
        detail: str(b?.detail, 500),
      });
      return res.ok ? json(200, res) : json(422, res);
    });
  }),
});

/** n8n error workflow: surfaces failed executions in the admin dashboard. */
http.route({
  path: "/n8n/workflow-error",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(request, "workflow-error");
    if (!auth.ok) return auth.response;
    return handle(async () => {
      const b = parse(auth.body);
      const executionId = str(b?.executionId, 64);
      const workflow = str(b?.workflow, 120);
      const message = typeof b?.message === "string" ? b.message.slice(0, 400) : undefined;
      if (!executionId || !workflow || !message) {
        return json(400, { error: "expected {executionId, workflow, message}" });
      }
      const res = await ctx.runMutation(internal.automation.recordWorkflowError, {
        executionId,
        workflow,
        message,
        node: str(b?.node, 120),
        loanId: str(b?.loanId, 64),
      });
      return json(200, res);
    });
  }),
});

http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => json(200, { ok: true, maxSkewSeconds: MAX_SKEW_SECONDS })),
});

export default http;
