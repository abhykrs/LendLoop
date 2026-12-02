import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { canonicalJson, sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "./lib/hmac";
import { loanStatus } from "./lib/validators";

const MAX_ATTEMPTS = 5;
const TIMEOUT_MS = 10_000;

/** 1s, 4s, 16s, 64s (+ jitter). */
function backoffMs(attempt: number) {
  return 1000 * 4 ** (attempt - 1) + Math.floor(Math.random() * 500);
}

class PermanentError extends Error {}

/**
 * Sends one signed loan event to the n8n webhook.
 *
 * Scheduled from the mutation that changed the loan, so it only runs if that
 * transaction committed. Convex doesn't auto-retry actions, so retries are
 * explicit: transient failures (network, timeout, 5xx, 429) reschedule this
 * action with backoff; permanent ones (other 4xx, e.g. bad signature) stop
 * immediately. The final outcome is always recorded as an automationEvent,
 * so a failure is visible on the loan and in the admin dashboard, never silent.
 */
export const loanEvent = internalAction({
  args: { loanId: v.id("loans"), status: loanStatus, attempt: v.number() },
  handler: async (ctx, { loanId, status, attempt }) => {
    const url = process.env.N8N_LOAN_EVENT_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_HMAC_SECRET;
    if (!url || !secret) {
      console.warn(`[notify] skipped ${loanId}:${status}: N8N_LOAN_EVENT_WEBHOOK_URL / LENDLOOP_HMAC_SECRET not set`);
      await ctx.runMutation(internal.automation.recordNotification, {
        loanId,
        status,
        outcome: "skipped",
        detail: "automation not configured",
      });
      return;
    }

    const payload = await ctx.runQuery(internal.automation.notificationPayload, { loanId, status });
    if (!payload) return;

    const body = canonicalJson(payload);
    const { timestamp, signature } = await sign(secret, "loan-event", body);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`timed out after ${TIMEOUT_MS}ms`)), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [TIMESTAMP_HEADER]: timestamp,
          [SIGNATURE_HEADER]: signature,
          "Idempotency-Key": payload.idempotencyKey,
        },
        body,
        signal: controller.signal,
      });
      if (!res.ok) {
        const msg = `n8n responded ${res.status}`;
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          throw new PermanentError(msg);
        }
        throw new Error(msg);
      }
      clearTimeout(timer);
    } catch (err) {
      clearTimeout(timer);
      const detail = err instanceof Error ? err.message : String(err);
      const permanent = err instanceof PermanentError;
      if (!permanent && attempt < MAX_ATTEMPTS) {
        const delay = backoffMs(attempt);
        console.warn(`[notify] ${loanId}:${status} attempt ${attempt} failed (${detail}); retrying in ${delay}ms`);
        await ctx.scheduler.runAfter(delay, internal.notify.loanEvent, { loanId, status, attempt: attempt + 1 });
        return;
      }
      console.error(`[notify] ${loanId}:${status} giving up after ${attempt} attempt(s): ${detail}`);
      await ctx.runMutation(internal.automation.recordNotification, {
        loanId,
        status,
        outcome: "failed",
        detail: `${detail} (after ${attempt} attempt${attempt > 1 ? "s" : ""})`,
      });
      return;
    }
    // Outside the try: a failure to record must not trigger a re-send.
    await ctx.runMutation(internal.automation.recordNotification, { loanId, status, outcome: "sent" });
  },
});
