# Glean

Glean helps a learner practice a language with a speaker, even when the language has no online dictionary or established spelling. Prepare a lesson, listen together, record or import examples and return to the speaker’s voice during review.

[Open Glean](https://app.glean.ianm.app/) · [Visit the site](https://glean.ianm.app/) · [Check builds and releases](https://github.com/ianmatson/glean/actions/workflows/glean.yml)

## Run locally

Use Node.js 24 or newer and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open [the learning app](http://localhost:5173) or [the marketing site](http://localhost:5174). No Cloudflare account or model key is needed. Use the Indonesian sample lesson to try Glean without recording anyone.

![The Six animals lesson with four pictures on the table and a dog selected for playback](apps/marketing/public/screens/interact-tablet.jpg)

| Workspace | Local command | Production hostname |
| --- | --- | --- |
| [Learning app](apps/app) | `npm run dev:app` | `app.glean.ianm.app` |
| [Marketing](apps/marketing) | `npm run dev:marketing` | `glean.ianm.app` |
| [Hono API](apps/api) | `npm run dev:api` | `app.glean.ianm.app/api/*` |

The two frontends build independently. The application Worker also handles the read-only `GET /api/health` endpoint.

## Listen to a sample

Choose an animal on the [public demo](https://glean.ianm.app/) and press the dial. Each mark represents the peak amplitude over part of the recording. The yellow hand shows playback progress. In the app, the red dial shows live microphone levels.

Glean computes the shape of a learner’s clip on the device. To limit memory use, clips over two minutes and untimed files over 1 MiB use a plain ring. Playback still works.

## Try an offline lesson

Use the production build to test the offline cache. Run the following from the root.

```sh
npm run offline
```

Visit [the production preview](http://localhost:4173) once with the server running. When the app is ready for offline use, stop the server, reload and replay a recording. Microphone access requires permission and a secure context such as localhost or HTTPS.

**Your material lives in this browser on this origin.** The development and preview servers use different ports, so each has a separate library. Save a backup before clearing site data, changing devices or moving between origins. Treat exported files like the original recordings. A backup contains readable material and has no built-in encryption.

Recordings can identify a speaker. Imported audio can also contain metadata from the original recorder. Keep identifiable material out of the sample lesson, screenshots, bug reports and source control.

### Check recovery before using real recordings

1. Make a short lesson with two pictures and one expression without a picture. Use disposable recordings. Leave one written form empty.
2. Save two takes of the same item, choose one for listening practice, flag it and make a backup. Keep the original library intact.
3. Open the same app in a fresh browser profile. Restore the backup, listen to both takes and check the selected take, flag and blank spelling.
4. Restore the same file again. Check that no lesson or recording was duplicated. Close the app, disconnect and reopen it. Review should still play the selected take.

Use a second profile or device for this check. Deleting the only local copy to test a backup puts that copy at risk.

## Verify

```sh
npm run verify
```

This runs type checks, unit tests, builds, Wrangler dry runs and local routing tests. It never publishes either hostname. The [app](infra/app.jsonc) and [marketing](infra/marketing.jsonc) Workers have separate configurations. Deployment is a separate operation that makes the selected hostname public.

GitHub Actions checks pull requests and deploys verified builds on pushes to `main`, including merges. See [production releases](docs/releases.md) for diagnostics, recovery and credential rotation.

The browser tests use an existing Google Chrome installation and Playwright’s WebKit. Close any previews on ports 4173 and 4174 before running the suite.

```sh
npx playwright install webkit
npm run test:e2e
```

The microphone tests use a generated tone. Verify physical microphone input, audio interruptions and offline relaunch on the intended device before relying on it in the field.

## Refresh the public images

With Chrome installed, run `npm run offline` in one terminal and `node apps/marketing/scripts/capture.js` in another to retake the lesson screenshots. This uses the credited samples as microphone input.

To regenerate the icons and share card, run `npm run build:marketing && npm run preview -w @glean/marketing` and then `node apps/marketing/scripts/brand.js` in a second terminal. Stop the previews before running browser tests.

See [architecture and scope](docs/architecture.md) for the learning stages, data boundaries and future work. Only sample material belongs in this repository. The [sample credits](apps/app/public/animals/credits.txt) include source links for the CC0 photographs and the unmodified Lingua Libre pronunciations under CC BY-SA 4.0.
