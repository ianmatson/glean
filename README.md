# Glean

Glean turns time with a speaker into listening practice you can take home. Bring pictures or questions, record the responses with permission, and practice with the same voice later. You can start even if the language has no online dictionary or agreed spelling.

[Open Glean](https://app.glean.ianm.app/) · [Visit the site](https://glean.ianm.app/) · [Check builds and releases](https://github.com/ianmatson/glean/actions/workflows/glean.yml)

## Opening an existing library

Open Glean with the same device, browser and profile you used for your lessons. Connect once, sign in with your email and enter the six-digit code in the tab where you requested it. You can use the app offline after sign-in. Before leaving coverage, look for **Ready to use offline** in Settings.

If Glean finds work from before accounts, it shows a count and date. Check the address before choosing **Yes, add to my account**. Only one account can claim that library. **Leave for now** preserves it for later in **Settings → Earlier work**. Your lessons stay in the browser either way.

## Import from Immerse

Choose **Import from Immerse** on the welcome screen or in Settings. Open the original ZIP file, choose or name a language and review the lessons before importing. Glean skips lessons you’ve already imported into that language, so your edits stay intact. Transcripts come in unchecked. Keep the ZIP for culture notes and questions, which stay out of Glean. You can import offline. Your usual sync settings apply.

## Sync between devices

**Sync is on by default when you sign in with a fresh browser profile or on a new device.** Glean syncs lessons, photos, recordings and practice history. Ask everyone recorded before storing their voice online. To keep new material local, choose **Settings → Sync → Pause** before recording, importing or restoring a backup. Pausing leaves existing copies in place.

Existing local-only libraries stay local, and a pause stays in effect until you resume. Claiming work from before Glean had accounts also turns sync off on that device. Choose **Turn on sync** or **Resume sync** in Settings when you’re ready to upload the whole library.

Finish or recover any unfinished recording on the device that made it. Wait for **Up to date**, then sign in with the same email on your other device. Keep Glean open while it transfers the library.

Keep working offline. Glean catches up when it’s open and connected again. If two offline edits conflict, look for a second lesson labeled “(conflict copy)”. Compare the versions before deleting either one.

**Deletions sync too.** Keep a separate `.glean` backup and verify it before clearing browser storage. You can restore one in Settings without enabling sync. Recordings may identify speakers. Cloud storage uses managed encryption and Glean operators can access the data. Use a trusted device and separate browser profiles on shared devices.

## Run locally

Use Node.js 24 or newer and npm. From the repository root, run

```sh
npm ci
npm run dev
```

Open [the learning app](http://localhost:5173) or [the marketing site](http://localhost:5174). The homepage has a public listening demo. Opening the app, including [the sample lesson](http://localhost:5173/#/sample), requires a verified email address.

For local development, use a test address such as `learner@example.org`. Wrangler writes the simulated message to the local file shown after `Text:` in the API terminal. Enter the six-digit code in the browser that requested it. No email leaves the machine. The local database, media bucket and mailbox need no Cloudflare login. Use `npm run dev` to start all three services together.

| Workspace | Local command | Production hostname |
| --- | --- | --- |
| [Learning app](apps/app) | `npm run dev:app` | `app.glean.ianm.app` |
| [Marketing](apps/marketing) | `npm run dev:marketing` | `glean.ianm.app` |
| [Hono API](apps/api) | `npm run dev:api` | `app.glean.ianm.app/api/*` |

The two frontends build independently. During development and preview the app proxies `/api` to the local Worker on port 8787. In production that Worker serves the app, sign-in and sync APIs. [Accounts and local libraries](docs/architecture.md#accounts-and-local-libraries) describes what leaves the device.

## Try a learning session

1. Start with two pictures. Ask a speaker to name each one. Point to the picture you hear, then add another when you’re ready.
2. Make a separate pass to record each response or import audio you already have. Keep the takes you like. You can add a written form later.
3. Open **Recall** from a lesson or the language’s home screen. When you hear a word or see it written, try to remember its meaning. When you see a picture or reminder, say the word aloud before revealing the answer.
4. Check your answer against the picture, reminder, recording or written word. Did you remember it? Choose **No**, **With effort** or **Yes**. Words you miss come back sooner. **Skip** leaves the schedule alone.
5. Bookmark anything you want to come back to. If two words sound similar, play them back to back.
6. Try the same process with the steps of a familiar activity or a story. Keep new words in the same language library so you can find them again.

[Recall](docs/recall.md) schedules understanding and speaking separately. Your answers only affect practice. To verify a transcript, use **Check** and listen to the original with the speaker.

## Connect to Glean over MCP

[Connect ChatGPT or Claude](https://glean.ianm.app/#connect) to `https://app.glean.ianm.app/api/mcp` with OAuth. You can edit lessons, play recordings or [build your own practice screen](docs/assistants.md#build-your-own-practice-screen) with the same cards and schedule you use in Glean. Manage access in [Connected apps](https://app.glean.ianm.app/#/connections).

> Which words did I miss the last time I tried to say them? Show me the pictures one at a time. Let me try before you play the recording.

Every connected app has full access to your synced library. It can read, change and delete lessons, photos and recordings. If you connected when Glean only accepted drafts, reconnect the app. You can still [review a draft first](docs/assistants.md#review-a-draft-first).

## Try an offline lesson

Use the production build to test the offline cache. Run the following from the root.

```sh
npm run offline
```

Visit [the production preview](http://localhost:4173) and sign in while the local services are running. When the app is ready for offline use, stop the services, reload and replay a recording. Microphone access requires permission and a secure context such as localhost or HTTPS. Signing out locks the library. Signing back in requires a connection and access to the same mailbox.

Each account has its own local library in this browser on this origin. The development and preview servers use different ports, so each has a separate local library even when the browser shares a localhost cookie. Save a backup before clearing site data, changing devices or moving between origins. Treat exported files like the original recordings. A backup contains readable material and has no built-in encryption.

Recordings can identify a speaker. Imported audio can also contain metadata from the original recorder. Keep identifiable material out of the sample lesson, screenshots, bug reports and source control.

### Check recovery before using real recordings

1. In the local preview, sign in with a test address and pause sync in Settings. Make a short lesson with two pictures and one expression without a picture. Use disposable recordings. Leave one written form empty.
2. Save two takes of the same item, choose one for listening practice, bookmark it and make a backup. Keep the original library intact.
3. Open the preview in a fresh browser profile with a different, unused test address. Pause sync and confirm the library is empty so you know the lesson came from the file. Choose **Settings → Restore from a file**. Listen to both takes and check the selected take, bookmark and blank spelling.
4. Restore the same file again. Check that no lesson or recording was duplicated. Close the app, disconnect and reopen it. Review should still play the selected take.

Use a second profile or device for this check. Deleting the only local copy to test a backup puts that copy at risk.

## Verify

```sh
npm run verify
```

This runs type checks, unit tests, builds, Wrangler dry runs and local Worker tests. One test takes the compiled app through sign-in and sign-out with an isolated database and simulated inbox. Verification never publishes either hostname. The [app](infra/app.jsonc) and [marketing](infra/marketing.jsonc) Workers have separate configurations.

GitHub Actions checks pull requests and deploys verified builds on pushes to `main`, including merges. See [production releases](docs/releases.md) for diagnostics, recovery and credential rotation.

The browser tests use an existing Google Chrome installation and Playwright’s WebKit. Close any previews on ports 4173 and 4174 before running the suite.

```sh
npx playwright install webkit
npm run test:e2e
GLEAN_BROWSER=webkit npm run test:e2e -w @glean/marketing
```

To test a complete loss of connectivity, run `npm run verify` first, then `npm run test:outage` for Chrome or `GLEAN_BROWSER=webkit npm run test:outage` for WebKit. These tests restart a temporary profile with the Worker unreachable, then exercise a multi-block transfer and an offline edit between independent browser databases. They never use your inbox or library.

The microphone tests use a generated tone. Verify physical microphone input, audio interruptions and offline relaunch on the intended device before relying on it in the field.

## Design and sample material

After a change to the homepage, refresh its link preview from the repository root with Chrome installed. The first build supplies the page used to capture the preview. The second includes the updated image in the release.

```sh
npm run build:marketing && node apps/marketing/scripts/share.js && npm run build:marketing
```

See [architecture and scope](docs/architecture.md) for the learning stages, data boundaries and future work. Use the sample lessons or made-up examples in issues and pull requests. Keep real learner material out of screenshots, logs and test files.

## License

The [MIT License](LICENSE) covers Glean’s code and documentation. It doesn’t apply to your library or recordings.

Dependencies, fonts and sample media keep their own licenses. See the third-party notices for the [app](apps/app/public/licenses.txt), [website](apps/marketing/public/licenses.txt) and [API](apps/api/THIRD_PARTY_NOTICES.txt).

The [table lesson](apps/app/public/table/credits.txt) pairs original AI-generated still lifes with recordings by Alfiyah Rizzy Afdiquni. The [animal lesson](apps/app/public/animals/credits.txt) uses CC0 photographs. Both use unmodified Lingua Libre pronunciations under CC BY-SA 4.0. The [site credits](apps/marketing/public/demo/credits.txt) travel with the public demo.
