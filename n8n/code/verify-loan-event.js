// Verifies the HMAC on an incoming loan event from Convex.
// Convex signs canonical JSON, so we re-canonicalize the parsed body.
const item = $input.first().json;
const h = item.headers || {};
const ts = h['x-lendloop-timestamp'];
const sig = String(h['x-lendloop-signature'] || '');
const now = Math.floor(Date.now() / 1000);
let reason = '';
if (!ts || !sig) reason = 'missing signature headers';
else if (!/^\d{1,12}$/.test(ts) || Math.abs(now - Number(ts)) > MAX_SKEW_SECONDS) reason = 'stale or malformed timestamp';
else {
  const expected = Buffer.from(hmac(ts, 'loan-event', canonicalJson(item.body)), 'hex');
  const given = Buffer.from(sig, 'hex');
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) reason = 'bad signature';
}
if (reason) {
  // Logged for operators; the caller only ever sees a generic 401.
  console.warn('[lendloop] rejected loan event: ' + reason);
  return [{ json: { valid: false } }];
}
return [{ json: { valid: true, event: item.body } }];
