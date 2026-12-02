# What I'd change for production

Short list, roughly in priority order.

1. **Real delivery + user preferences.**
   - Replace the mock nodes with email (Postmark/SES) through n8n credentials.
   - Add per-user notification settings and an unsubscribe link.
   - Handle bounces by writing them back as `failed`.

2. **Separate keys per direction, and rotation.**
   - Use one HMAC secret for Convex→n8n and another for n8n→Convex.
   - Add a key id header (`X-LendLoop-Key-Id`) so keys can rotate with an overlap window.
   - Keep the secrets in a secrets manager.

3. **Durable dedupe in n8n.**
   - Workflow static data is per-workflow and lost if the workflow is re-imported.
   - Better: a small Postgres table keyed on `idempotencyKey`. Or ask Convex "already delivered?" before sending: the `automationEvents` table already knows.

4. **Queue-based outbound + dead-letter.**
   - Swap scheduler retries for the Convex Workpool / Action Retrier components. They give bounded concurrency and a visible dead-letter list.
   - Add a "retry now" button in Admin → Automation.

5. **n8n hardening.**
   - Run in queue mode with Postgres, not SQLite.
   - Put n8n behind TLS and an IP allowlist.
   - Restrict `$env` access to only the variables workflows need (`N8N_BLOCK_ENV_ACCESS_IN_NODE=true`, then use credentials + the HTTP node's header auth instead of Code-node signing).
   - Pin the n8n image version.

6. **Rate limiting and abuse controls.**
   - Limit borrow requests per user per hour.
   - Use the Convex rate-limiter component on mutations.
   - Add report and block between users.
   - Turn on Clerk bot protection.

7. **Better loan lifecycle.**
   - Auto-decline overlapping pending requests when one is approved.
   - Expire stale requests after their start date.
   - Add pick-up confirmation and in-app messaging, instead of revealing emails after approval.

8. **Time zones.**
   - Dates are UTC calendar days. Store each neighborhood's time zone, and compute "today" and the 09:00 reminder run in local time.

9. **Pagination.**
   - `browse`, `incoming` and `loans.all` return everything (capped at 500 for admins). Move them to `paginate()` with cursors and a search index on tool names.

10. **Observability.**
    - Ship Convex logs to a log stream (Axiom/Datadog).
    - Alert on `automationEvents.outcome = failed`, and when the daily reminder job didn't run at all (heartbeat).
    - Add Sentry in Next.js.

11. **Data lifecycle.**
    - Handle Clerk `user.deleted` webhooks (Svix-verified) to anonymize users.
    - Set a retention policy for `automationEvents`.
    - Add a privacy notice explaining the email reveal on approval.

12. **CI.**
    - Run typecheck, tests and `npm run n8n:build` with a git diff check, so the exported JSON can't drift from `n8n/code`.
    - Add Playwright smoke tests against a preview deployment.
