// Generates n8n/workflows/*.json from n8n/code/*.js.
//
// Why: Code-node JavaScript inside exported JSON is unreadable and untestable.
// Keeping it in real .js files lets tests/n8n-code.test.ts execute exactly the
// code n8n will run (and check its HMAC matches Convex's). Run `npm run n8n:build`
// after editing n8n/code, then re-import. The exported JSON contains NO secrets:
// the HMAC key and Convex URL are read from the container env at runtime.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const codeDir = join(root, "n8n", "code");
const outDir = join(root, "n8n", "workflows");

export const WORKFLOW_IDS = {
  notify: "LLloanEventNtfy1",
  reminders: "LLoverdueRemind1",
  errors: "LLerrorHandler01",
};

const prelude = readFileSync(join(codeDir, "_prelude.js"), "utf8");
export const codeFor = (file, withPrelude) => {
  const src = readFileSync(join(codeDir, file), "utf8");
  return withPrelude ? `${prelude}\n${src}` : src;
};

// Deterministic UUID-shaped ids so regenerated files diff cleanly.
const uuid = (seed) => {
  const h = createHash("sha1").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 };

function node(wf, name, type, typeVersion, position, parameters, extra = {}) {
  return { id: uuid(`${wf}:${name}`), name, type, typeVersion, position, parameters, ...extra };
}

const code = (wf, name, position, file, { prelude: p = false, perItem = false, extra = {} } = {}) =>
  node(wf, name, "n8n-nodes-base.code", 2, position, {
    ...(perItem ? { mode: "runOnceForEachItem" } : {}),
    jsCode: codeFor(file, p),
  }, extra);

const signedHttp = (wf, name, position, method) =>
  node(
    wf,
    name,
    "n8n-nodes-base.httpRequest",
    4.2,
    position,
    {
      method,
      url: "={{ $json.url }}",
      sendHeaders: true,
      specifyHeaders: "json",
      jsonHeaders: "={{ JSON.stringify($json.headers) }}",
      ...(method === "POST"
        ? { sendBody: true, contentType: "raw", rawContentType: "application/json", body: "={{ $json.body }}" }
        : {}),
      options: { timeout: 10000 },
    },
    RETRY,
  );

const respond = (wf, name, position, status, body) =>
  node(wf, name, "n8n-nodes-base.respondToWebhook", 1.1, position, {
    respondWith: "json",
    responseBody: JSON.stringify(body),
    options: { responseCode: status },
  });

const ifTrue = (wf, name, position, expr) =>
  node(wf, name, "n8n-nodes-base.if", 2, position, {
    conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict" },
      conditions: [
        {
          id: uuid(`${wf}:${name}:cond`),
          leftValue: expr,
          rightValue: "",
          operator: { type: "boolean", operation: "true", singleValue: true },
        },
      ],
      combinator: "and",
    },
    options: {},
  });

/** Linear and branching connections: [from, to, outputIndex?] */
function connect(pairs) {
  const c = {};
  for (const [from, to, out = 0] of pairs) {
    c[from] ??= { main: [] };
    while (c[from].main.length <= out) c[from].main.push([]);
    c[from].main[out].push({ node: to, type: "main", index: 0 });
  }
  return c;
}

const settings = (withErrorWorkflow) => ({
  executionOrder: "v1",
  saveDataErrorExecution: "all",
  saveDataSuccessExecution: "all",
  ...(withErrorWorkflow ? { errorWorkflow: WORKFLOW_IDS.errors } : {}),
});

function workflow(id, name, nodes, connections, withErrorWorkflow = true) {
  return { id, name, active: false, nodes, connections, settings: settings(withErrorWorkflow), pinData: {}, meta: { templateCredsSetupCompleted: true } };
}

// ---------------------------------------------------------- 1. notifications
const N = "notify";
const notify = workflow(
  WORKFLOW_IDS.notify,
  "LendLoop - Loan event notification",
  [
    node(N, "Loan event webhook", "n8n-nodes-base.webhook", 2, [0, 300], {
      httpMethod: "POST",
      path: "lendloop-loan-event",
      responseMode: "responseNode",
      options: {},
    }, { webhookId: uuid("lendloop-loan-event") }),
    code(N, "Verify HMAC signature", [220, 300], "verify-loan-event.js", { prelude: true }),
    ifTrue(N, "Signature valid?", [440, 300], "={{ $json.valid }}"),
    respond(N, "Respond 401", [660, 480], 401, { error: "unauthorized" }),
    code(N, "Dedupe by idempotency key", [660, 200], "dedupe.js"),
    ifTrue(N, "Already delivered?", [880, 200], "={{ $json.duplicate }}"),
    respond(N, "Respond 200 (duplicate)", [1100, 60], 200, { ok: true, duplicate: true }),
    code(N, "Compose message", [1100, 280], "compose-notification.js"),
    code(N, "Deliver (mock: log)", [1320, 280], "deliver-mock.js", { prelude: true, extra: RETRY }),
    code(N, "Remember key", [1540, 280], "mark-seen.js"),
    respond(N, "Respond 200", [1760, 280], 200, { ok: true }),
  ],
  connect([
    ["Loan event webhook", "Verify HMAC signature"],
    ["Verify HMAC signature", "Signature valid?"],
    ["Signature valid?", "Dedupe by idempotency key", 0],
    ["Signature valid?", "Respond 401", 1],
    ["Dedupe by idempotency key", "Already delivered?"],
    ["Already delivered?", "Respond 200 (duplicate)", 0],
    ["Already delivered?", "Compose message", 1],
    ["Compose message", "Deliver (mock: log)"],
    ["Deliver (mock: log)", "Remember key"],
    ["Remember key", "Respond 200"],
  ]),
);

// --------------------------------------------------------------- 2. reminders
const R = "reminders";
const reminders = workflow(
  WORKFLOW_IDS.reminders,
  "LendLoop - Daily overdue reminders",
  [
    node(R, "Every day 09:00 UTC", "n8n-nodes-base.scheduleTrigger", 1.2, [0, 300], {
      rule: { interval: [{ field: "cronExpression", expression: "0 9 * * *" }] },
    }),
    code(R, "Sign request", [220, 300], "sign-overdue-request.js", { prelude: true }),
    signedHttp(R, "GET overdue loans", [440, 300], "GET"),
    code(R, "One item per loan", [660, 300], "split-loans.js"),
    code(R, "Send reminder (mock: log)", [880, 300], "send-reminder-mock.js", { prelude: true, perItem: true }),
    code(R, "Sign write-back", [1100, 300], "sign-reminder-status.js", { prelude: true, perItem: true }),
    signedHttp(R, "POST reminder status", [1320, 300], "POST"),
  ],
  connect([
    ["Every day 09:00 UTC", "Sign request"],
    ["Sign request", "GET overdue loans"],
    ["GET overdue loans", "One item per loan"],
    ["One item per loan", "Send reminder (mock: log)"],
    ["Send reminder (mock: log)", "Sign write-back"],
    ["Sign write-back", "POST reminder status"],
  ]),
);

// ------------------------------------------------------------ 3. error handler
const E = "errors";
const errors = workflow(
  WORKFLOW_IDS.errors,
  "LendLoop - Error handler",
  [
    node(E, "On workflow error", "n8n-nodes-base.errorTrigger", 1, [0, 300], {}),
    code(E, "Build signed report", [220, 300], "sign-error-report.js", { prelude: true }),
    signedHttp(E, "POST to Convex", [440, 300], "POST"),
  ],
  connect([
    ["On workflow error", "Build signed report"],
    ["Build signed report", "POST to Convex"],
  ]),
  false, // an error workflow must not point at itself
);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(outDir, { recursive: true });
  for (const [file, wf] of [
    ["loan-event-notification.json", notify],
    ["overdue-reminders.json", reminders],
    ["error-handler.json", errors],
  ]) {
    writeFileSync(join(outDir, file), JSON.stringify(wf, null, 2) + "\n");
    console.log(`wrote n8n/workflows/${file} (${wf.nodes.length} nodes)`);
  }
}
