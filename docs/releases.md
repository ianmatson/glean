# Production releases

[Actions history](https://github.com/ianmatson/glean/actions/workflows/glean.yml) · [Learning app](https://app.glean.ianm.app/) · [Marketing site](https://glean.ianm.app/)

The [Glean workflow](../.github/workflows/glean.yml) runs on pull requests to `main`, pushes to `main` including merges, and manual runs. Only the current tip of `main` can deploy. Use **Run workflow** on `main` to rebuild and republish.

## What happens on a push

The [checks](../.github/workflows/checks.yml) and release run in four jobs.

1. **Build** packages both sites and the compiled API in one artifact.
2. **Types and unit tests** run alongside the build. This job checks types across the repo and runs the API tests and two app unit tests.
3. The **Workers** job [restores the build](../.github/actions/restore-build/action.yml), checks the Workers locally and runs three Chrome scenarios covering Immerse cancellation and retry, [offline restart](../apps/app/tests/offline-worker.mjs) and [two-profile sync](../apps/app/tests/sync-worker.mjs).
4. **Release** uses the same artifact after all checks pass. The [release script](../infra/release.mjs) stages both Workers, switches the app first and [checks its live assets and API routes](../infra/smoke.mjs). It then switches the marketing site and checks only the active Cloudflare version. The site has no tests.

Releases run one at a time. The summary records the previous and staged version IDs. On failure, the script tries to restore the previous versions in reverse order, leaving any newer deployments alone.

## When a check fails

Read the assertion in the job log. To reproduce locally, use the same commit and run `npm ci` and `npm run verify`. For the Chrome scenarios, run `npm run test:e2e` for import or `npm run test:outage` for restart and sync. Use `npm run smoke` only on the deployed commit to check the live app.

**Re-run failed jobs** reuses a successful build for seven days. After that, choose **Re-run all jobs**.

## Production diagnostics

Only the production app Worker forwards events from the two Glean sites to PostHog. The GitHub `production` environment holds the Glean project's ingestion token as `POSTHOG_PROJECT_TOKEN` and its regional API origin as `POSTHOG_HOST`. Use the public project token, never a personal API key. The release step sets these Worker variables and the short commit SHA. Removing the token and redeploying disables forwarding. Local development and CI leave it off.

The [event list](../packages/telemetry/events.ts) covers screen visits, links to the app, import milestones, lesson creation, recording, practice, sync failures and errors. Each page load gets a random visit ID. The client skips automated browsers and respects Do Not Track and Global Privacy Control. Events normally stay in memory and are skipped offline. The sole exception is a save interrupted before the browser can report its outcome. During an import, Glean checkpoints the original visit ID, browser, build and numeric measurements locally. On reopening that library, Glean queues an interruption report for that attempt and retries on reconnect or a later launch until acknowledged. The [Worker](../apps/api/src/telemetry.ts) rejects arbitrary strings and additional properties. Exception frames contain bundle coordinates only. No replay script, URL parameters, lesson text, media, files, email addresses or account IDs are included.

In **Recent import attempts**, group by the original visit and attempt number. For `immerse_import_interrupted`, `file_index` is the one-based media position. `operation` is the last observed step, `source_bytes` is that entry’s uncompressed size and `bytes` counts durably saved output, including reused files. If the browser lost the last in-flight measurement, the report shows the last durable checkpoint. The event arrives on recovery and cannot diagnose the reason for a reload. A resume starts a new attempt and records how many files it reused. An unfinished event sequence alone does not establish a crash. Use `telemetry_check` for manual delivery checks to keep them out of the product counts.

## Account service

Only the app Worker binds to the `glean-accounts` D1 database, the sender `signin@glean.ianm.app`, the private `glean-private-library` R2 bucket and rate limiters for sign-in and sync. The [local](../apps/api/wrangler.jsonc) and [production](../infra/app.jsonc) manifests describe the same bindings. Local development emulates all bindings. Keep remote binding flags off in local and test configurations.

The sending subdomain is `glean.ianm.app`. Check its status and DNS records through a local Wrangler login if delivery fails. [Email Sending](https://developers.cloudflare.com/email-service/platform/pricing/) must allow arbitrary recipients. Check the account’s [sending limits](https://developers.cloudflare.com/api/email-sending/limits/methods/get/) before raising the pilot cap in [accounts.ts](../apps/api/src/accounts.ts).

```sh
npx wrangler email sending settings glean.ianm.app
npx wrangler email sending dns get glean.ianm.app
```

Schema changes are separate from Worker releases. Keep migrations additive and compatible with both the deployed Worker and its replacement. Test them with `npm run verify`. Before pushing code that depends on a new schema to main, review the pending [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) and apply them with the local operator login. The deployment token never needs to run arbitrary production SQL.

```sh
npx wrangler d1 migrations list glean-accounts --remote -c infra/app.jsonc
npx wrangler d1 migrations apply glean-accounts --remote -c infra/app.jsonc
```

Rolling back a Worker leaves D1 and local libraries intact. The pre-account app opens the original `glean` database without checking ownership. It cannot open the new account-specific libraries. For a sign-in outage, prefer a fix that preserves the account boundary. Before any manual rollback to that older version, account for who has access to shared devices. Never clear a learner’s browser data as a recovery step. A real inbox delivery check requires a recipient who requested a code.

## MCP and the draft inbox

Apply `0003_oauth.sql`, `0004_lesson_drafts.sql` and `0005_library_access.sql` in order before release. The last migration marks old requests and connections as lacking full consent. It keeps client registrations usable. The new Worker accepts a single scope, `library:manage`. Clients authorized under the old service must reconnect. A cached approval page cannot grant broader access. Newer connections can only use the tools exposed by the deployed Worker. No separate model service is required.

[The SDK integration test](../infra/mcp.test.mjs) exercises discovery, authorization, draft review, direct edits, recordings, transcripts, Recall, quizzes, browser sync and disconnection. [The client test](../infra/glean-client.test.mjs) runs the local OAuth callback, including cancellation and revoked access. Both use disposable Workers and simulated mail. Run `node --test infra/mcp.test.mjs infra/glean-client.test.mjs` after building the app and API.

Production checks cover both discovery paths, the OAuth challenge at the MCP URL and signed-out denial for drafts and connections. They never register clients, create drafts or authorize a connection. To diagnose a hosted connection, start with [setup](assistants.md). Verify the callback and public-client registration settings. Keep tokens, browser cookies, consent links and client content out of logs and reports.

## Private media

Provision the Standard R2 bucket before the first sync release. Only the app Worker needs this binding. Keep the public development URL off and the custom domain list empty. The migration `0002_sync.sql` adds the revision, receipt and block tables to the existing database.

```sh
npx wrangler r2 bucket dev-url get glean-private-library
npx wrangler r2 bucket domain list glean-private-library
```

Production smoke checks require a signed-out sync request to return 401 with no caching. Never put a real session or recording in CI. Inspect aggregate Workers, D1 and [R2 usage](https://developers.cloudflare.com/r2/pricing/) in the account dashboard. The included R2 allowance is shared across projects.

Keep D1 and R2 together during recovery. A D1 restore alone cannot restore deleted R2 objects. Reverting a Worker leaves existing media in place. Do not delete an account by hand. The database cascades its references, which would strand the private R2 objects. Any future erasure workflow must prevent new writes, remove the account’s sync objects and any generated files under `ml/v1/<account ID>/` before discarding their keys and account for disconnected devices.

### Estimating pilot costs

Start with the account’s existing usage. One 5 GiB library occupies about 5.37 decimal GB. Syncing it to another browser creates a second local copy and reads the existing objects. Allow for retired files and interrupted transfers as well. Check the current [R2 Standard allowance and rates](https://developers.cloudflare.com/r2/pricing/) before increasing the limit.

An idle, visible tab with sync enabled checks the revision about once a minute. Two tabs open eight hours a day for 30 days make roughly 28,800 checks. Each hits the [Worker](https://developers.cloudflare.com/workers/platform/pricing/) and [D1](https://developers.cloudflare.com/d1/platform/pricing/). An unchanged revision needs no R2 download. Reopening the tab, reconnecting, editing and pressing **Sync now** can trigger extra checks.

Watch request counts as well as bytes. A first upload of 3,000 distinct short recordings takes 3,000 R2 writes for the audio, plus the compressed library metadata. A title edit can reuse every audio block. In a large library, frequent edits still send the full metadata file and ask D1 to check the list of blocks. Track those costs separately from file storage.

## Sample recordings

The [audio manifest](../infra/sample-audio.json) lists the SHA-256 digests of the credited public WAV files. The homepage and the app share the table recordings. The animal recordings remain in the app so older backups can find them. The Worker checks compare the app build against this manifest and reject missing credits, unexpected audio and backup files.

To add a public sample, verify the original file and license at the source, include the attribution alongside the media, and record the verified digest in the manifest. Preserve the paths of existing samples. A learner’s backup can refer to one of those paths even after the lesson changes.

## Recovery

If a run was cancelled or lost its runner, the release script may not have finished recovery. Review the run summary and check the live version of each affected Worker before making changes.

```sh
npx wrangler deployments status -c infra/app.jsonc
npx wrangler deployments status -c infra/marketing.jsonc
```

If a failed version is still live, restore the corresponding known-good version from the run summary. For example, replace `VERSION_ID` with the previous app version.

```sh
npx wrangler versions deploy VERSION_ID@100 -c infra/app.jsonc
```

Use the marketing config for the site. Confirm the version after switching traffic. A code rollback leaves the learner’s local database untouched. Keep storage changes backward compatible. Revert the faulty source commit or land a fix on `main` before the next release.

## Access

The GitHub `production` environment allows only branch `main`. Its variable `CLOUDFLARE_ACCOUNT_ID` identifies the account. Its secret `CLOUDFLARE_API_TOKEN` is exposed only to the release step. Use [Workers Editor](https://developers.cloudflare.com/workers/authorization/workers/) scoped to `glean-app` and `glean-marketing`. The version commands leave the [existing custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) in place.

To rotate the credential, generate a replacement in [Cloudflare](https://dash.cloudflare.com/?to=/:account/settings/api-tokens), replace the environment secret in [GitHub](https://github.com/ianmatson/glean/settings/environments), run the workflow on `main` and check the live result before revoking the old credential. Keep local Wrangler logins, real recordings and learner backups out of Actions.
