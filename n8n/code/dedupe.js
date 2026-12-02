// Idempotency: Convex may retry a delivery we already handled (e.g. our 200
// got lost). Keys are remembered in workflow static data for 7 days.
// Note: static data persists only for active (production) executions.
const store = $getWorkflowStaticData('global');
store.seen = store.seen || {};
const now = Date.now();
for (const [k, at] of Object.entries(store.seen)) if (now - at > 7 * 86400000) delete store.seen[k];
const event = $input.first().json.event;
return [{ json: { event, duplicate: Boolean(store.seen[event.idempotencyKey]) } }];
