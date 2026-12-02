// MOCK DELIVERY. Replace this node with a Send Email / Slack / Twilio node
// that uses an n8n credential. Logs a redacted address to keep logs low-PII.
const m = $input.first().json;
console.log('[lendloop] notify ' + redactEmail(m.to) + ' | ' + m.subject + ' | key=' + m.idempotencyKey);
return [{ json: { ...m, delivered: true } }];
