// Mark as seen only AFTER delivery succeeded, so a failed run can be retried.
const store = $getWorkflowStaticData('global');
store.seen = store.seen || {};
const m = $input.first().json;
store.seen[m.idempotencyKey] = Date.now();
return [{ json: { ok: true, idempotencyKey: m.idempotencyKey } }];
