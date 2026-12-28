# Working on Glean

- Delegate only user-facing frontend work to Claude Opus 5.6. This includes visual design, UI components, interactions and their browser checks. Never substitute Sonnet. If Opus is unavailable, flag the blocker and continue independent work.
- Give user-facing copywriting and editing to an Astra subagent. Keep UI design, layout and interaction changes with Opus.
- Handle all non-user-facing work yourself as Codex or with an Astra subagent. This includes backend services, authentication and storage internals, backups, migrations, data integrity, infrastructure, CI, and every ML task. Never assign model training, inference, embeddings, labeling or evaluation to Opus. Split mixed work at a typed interface.
- Supply any needed media files and their attribution to the frontend designer. Keep real learner material, session recordings, identities and raw meeting notes out of the repository, logs and fixtures.
- Preserve the three flexible learning stages and a shared, project-scoped library. A spelling correction or a practice attempt must preserve the original example. Keep learner answers distinct from checked language evidence.
- Require the same verified email sign-in for everyone who opens the app. Keep the public demo independent. After sign-in, recording and review must work offline without a running model. Test account isolation, offline behavior and recovery whenever storage changes. Never attach email addresses to recordings, exports or training data.
- Run `npm run verify` before handoff. The two Cloudflare builds are independent. Verification uses dry runs and must leave live DNS and deployments alone.
- Every push to `main` triggers a production release. Check the [workflow](.github/workflows/glean.yml) and [release guide](docs/releases.md) before changing deployment behavior. Let CI deploy the tested artifact and keep Cloudflare credentials out of build and test steps.

## Which tests to keep

Keep the marketing site free of automated tests. Keep very few app tests. Prioritize cases where someone could lose their work or lose access to it offline. Check visual changes directly during development.

Add or keep a test only when you can name a plausible mistake a future agent could make and the consequence the test would catch. Prefer the smallest reliable check of that behavior. Keep a regression test when a real bug is easy to reintroduce.

Skip tests written just to increase coverage or test counts. Cut checks that mirror implementation details, compare a value to its own source, or repeat a failure another test already catches just as well. Keep additional browsers, inputs or test layers when they expose a distinct risk. If a useful test flakes, fix the cause or replace it with a reliable check of the same risk.
