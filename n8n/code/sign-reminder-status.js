// Runs once per item. The body is sent byte-for-byte as signed.
const body = JSON.stringify({
  loanId: $json.loanId,
  reminderDate: $json.reminderDate,
  idempotencyKey: $json.idempotencyKey,
  outcome: $json.outcome,
  detail: $json.detail,
});
return { json: { url: CONVEX + '/n8n/reminder-status', body, headers: signedHeaders('reminder-status', body) } };
