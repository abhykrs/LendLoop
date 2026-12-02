// Error Trigger payload: execution errors carry $json.execution, trigger
// errors (e.g. a schedule failed to fire) carry $json.trigger instead.
const d = $input.first().json;
const exec = d.execution || {};
const err = exec.error || (d.trigger && d.trigger.error) || {};
const report = {
  executionId: String(exec.id || 'trigger-' + Date.now()),
  workflow: (d.workflow && d.workflow.name) || 'unknown workflow',
  node: exec.lastNodeExecuted || (err.node && err.node.name) || undefined,
  message: String(err.message || 'Unknown error').slice(0, 400),
};
console.error('[lendloop] workflow failed: ' + report.workflow + ' / ' + report.node + ': ' + report.message);
const body = JSON.stringify(report);
return [{ json: { url: CONVEX + '/n8n/workflow-error', body, headers: signedHeaders('workflow-error', body) } }];
