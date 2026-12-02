// ---- LendLoop signing prelude (inlined into Code nodes by scripts/build-n8n.mjs) ----
// Mirrors convex/lib/hmac.ts. Secret comes from the container env, never the workflow JSON.
const crypto = require('crypto');
const SECRET = $env.LENDLOOP_HMAC_SECRET;
const CONVEX = String($env.CONVEX_SITE_URL || '').replace(/\/$/, '');
const MAX_SKEW_SECONDS = 300;
if (!SECRET) throw new Error('LENDLOOP_HMAC_SECRET is not set in the n8n environment');
function canonicalJson(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']';
  return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort()
    .map((k) => JSON.stringify(k) + ':' + canonicalJson(v[k])).join(',') + '}';
}
function hmac(ts, scope, body) {
  return crypto.createHmac('sha256', SECRET).update(ts + '.' + scope + '.' + body).digest('hex');
}
function signedHeaders(scope, body) {
  const ts = String(Math.floor(Date.now() / 1000));
  return { 'X-LendLoop-Timestamp': ts, 'X-LendLoop-Signature': hmac(ts, scope, body) };
}
function redactEmail(email) {
  return String(email).replace(/^(.).*(@.*)$/, '$1***$2');
}
// ---- end prelude ----
