# Working on Glean

- Delegate frontend work, including user-facing design, client code and browser interactions, to Claude Opus. Prefer Opus 5.6 when available. Always choose Opus over Sonnet for Claude work. If Opus is unavailable, flag the blocker and continue independent work.
- Keep model training, inference, embeddings, data labeling pipelines and ML evaluation with Codex. Never delegate ML work to Claude 5.6. Split tasks that cross the UI and ML boundary at a typed contract.
- Supply any needed media files and their attribution to the frontend designer. Keep real learner material, session recordings, identities and raw meeting notes out of the repository, logs and fixtures.
- Preserve the three flexible learning stages and a shared, project-scoped library. A spelling correction or a practice attempt must preserve the original example. Keep learner answers distinct from checked language evidence.
- Require the same verified email sign-in for everyone who opens the app. Keep the public demo independent. After sign-in, recording and review must work offline without a running model. Test account isolation, offline behavior and recovery whenever storage changes. Never attach email addresses to recordings, exports or training data.
- Run `npm run verify` before handoff. The two Cloudflare builds are independent. Verification uses dry runs and must leave live DNS and deployments alone.
- Every push to `main` triggers a production release. Check the [workflow](.github/workflows/glean.yml) and [release guide](docs/releases.md) before changing deployment behavior. Let CI deploy the tested artifact and keep Cloudflare credentials out of build and test steps.
