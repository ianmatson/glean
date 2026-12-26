# Production releases

[Actions history](https://github.com/ianmatson/glean/actions/workflows/glean.yml) · [Learning app](https://app.glean.ianm.app/) · [Marketing site](https://glean.ianm.app/)

The [Glean workflow](../.github/workflows/glean.yml) runs on pull requests to `main`, pushes to `main` including merges, and manual runs. Only the current tip of `main` can deploy. Use **Run workflow** on `main` to rebuild and republish.

## What happens on a push

1. A clean Ubuntu runner installs locked dependencies, runs `npm run verify` and exercises the production builds in Chrome. It packages the two sites and compiled API as one artifact. A macOS runner tests the same app build with WebKit, including the recording APIs. The suite uses a generated test tone and the bundled examples. Failed browser traces are kept for three days. Use only public or synthetic examples in these tests.
2. Once both jobs pass on main, a separate job downloads that artifact, checks its digest and runs the local Worker tests on the restored files. The release job never rebuilds the sites.
3. The [release script](../infra/release.mjs) stages both new versions before changing traffic. It expects a single live version of each Worker. It publishes the app first, checks the public HTTPS responses, then publishes and checks the marketing site. The run summary records the previous and staged version IDs.
4. The [live checks](../infra/smoke.mjs) compare deployed files with the tested bytes and check API routing. Temporary propagation delays are retried. On failure the script attempts to restore the previous versions in reverse order, skipping any Worker another deployment has already changed.

To check a release locally, use the exact commit and run `npm ci`, `npm run verify`, then `npm run smoke`. The last command reads the public sites. A local build of a different commit may differ from production.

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
