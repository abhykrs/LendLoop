/**
 * HMAC-SHA256 signing shared by every Convex <-> n8n channel.
 *
 *   signed string = `${timestamp}.${scope}.${body}`
 *   headers       = X-LendLoop-Timestamp: <unix seconds>
 *                   X-LendLoop-Signature: <hex hmac>
 *
 * - timestamp gives replay protection: receivers reject anything older than
 *   MAX_SKEW_SECONDS (and write-backs are idempotent on top of that).
 * - scope binds a signature to one channel ("loan-event", "overdue-loans",
 *   ...), so a valid signature captured on one endpoint can't be replayed
 *   against another.
 * - body is the exact bytes sent. For Convex -> n8n we send canonical JSON
 *   (sorted keys, no whitespace) so n8n can re-derive the same bytes from the
 *   parsed webhook body without needing raw-body access.
 *
 * Uses only Web Crypto so it runs in the Convex runtime, Node and the browser.
 * n8n/workflows/*.json contain a byte-for-byte equivalent in Code nodes; see
 * tests/n8n-signing.test.ts which checks the two agree.
 */

export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const MAX_SKEW_SECONDS = 300;

export type Scope = "loan-event" | "overdue-loans" | "reminder-status" | "workflow-error";

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

const encoder = new TextEncoder();

async function importKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sign(
  secret: string,
  scope: Scope,
  body: string,
  timestamp: number = Math.floor(Date.now() / 1000),
): Promise<{ timestamp: string; signature: string }> {
  const key = await importKey(secret);
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${scope}.${body}`));
  return { timestamp: String(timestamp), signature: toHex(mac) };
}

/** Constant-time comparison of two hex strings. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export async function verify(
  secret: string,
  scope: Scope,
  body: string,
  timestampHeader: string | null,
  signatureHeader: string | null,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<VerifyResult> {
  if (!secret) return { ok: false, reason: "server secret not configured" };
  if (!timestampHeader || !signatureHeader) return { ok: false, reason: "missing signature headers" };
  if (!/^\d{1,12}$/.test(timestampHeader)) return { ok: false, reason: "malformed timestamp" };
  const ts = Number(timestampHeader);
  if (Math.abs(nowSeconds - ts) > MAX_SKEW_SECONDS) return { ok: false, reason: "stale timestamp" };
  const expected = await sign(secret, scope, body, ts);
  if (!safeEqual(expected.signature, signatureHeader.trim().toLowerCase())) {
    return { ok: false, reason: "bad signature" };
  }
  return { ok: true };
}
