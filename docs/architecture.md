# Glean architecture

Glean helps a learner prepare material, work with a speaker and practice privately. Some languages have no online resources or agreed spelling. A learner can save a recording immediately and add a written form later.

## Deployment boundaries

| Hostname | Build input | Responsibility |
| --- | --- | --- |
| `glean.ianm.app` | `apps/marketing/dist` | Public site with a link to the learning app |
| `app.glean.ianm.app` | `apps/app/dist` and the compiled `apps/api/dist/index.js` | Email sign-in, account-scoped library sync, offline lessons, review, a private draft inbox and the API under `/api` |

Each [Workers Custom Domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/#certificates) has its own build and exact hostname. The nested app hostname receives its own certificate when connected. The marketing site has no API or lesson data bindings. API requests and OAuth discovery under `/.well-known/oauth-*` go to Hono before the app navigation fallback. The service worker skips both paths. The public [agent guide](../apps/app/public/llms.txt) contains only the tool contract and suggested prompts.

## Accounts and local libraries

The homepage demo plays bundled public examples. Everyone entering the learning app signs in the same way, including people following a link to the sample lesson. The first sign-in on a browser requires a connection. A learner can keep recording and practicing offline on a previously authorized device.

1. The browser posts an address to `/api/auth/code`. The Worker sends a six-digit code from `signin@glean.ianm.app` through Cloudflare Email Service. Both new and returning users see the same response. A one-time cookie binds the code to that browser.
2. The browser posts the address and code to `/api/auth/verify`. D1 consumes a successful code once. Only then does the Worker find or create the account by verified email. A random account ID stays stable across sign-ins. The Worker sets an opaque, host-only session cookie and returns the ID and address.
3. `GET /api/auth/session` returns the current account or an explicit null. A temporary network or server failure leaves an existing offline session usable. The service worker caches the app files and sample assets and excludes every API request.
4. `POST /api/auth/logout` revokes the session for the specified account. The app locks locally when signed out and preserves the library. A delayed sign-out from a different account cannot revoke the new account’s session.

Use the opaque account ID to select local storage. Keep identity separate from the people in a recording. While waiting for a code, a tab remembers the address in session storage so the learner can switch to their mail app. Glean never inserts the account address into a lesson or exported backup. The email service receives the destination and message. The Worker stores the verified email, ID and creation time in D1. Session records contain a token digest, account ID and expiration. A database read alone does not expose a valid session cookie or a usable sign-in code.

For the pilot, codes last ten minutes and allow five guesses. Requesting a fresh code replaces the previous one. Sends are limited to one per minute and six per hour per address, with a total of 90 per rolling day for Glean. The Worker also applies a short per-IP limit at the edge. Code rows retain address and browser digests for throttling. New send requests prune rows older than a day and expired sessions. The sign-in cookie expires after 180 days. Sign back in when connected if the server session has expired.

Local access assumes a trusted browser profile. Account selection and sign-out do not encrypt files on the device. Protect the device, browser profile, mailbox and exported backups accordingly. New account libraries sync automatically after sign-in. Only records that finished syncing can be recovered from the account. Clearing browser data or losing the device can destroy any work that has yet to sync.

### Moving from the first release

The `glean-device` database stores the current account ID, a counter for ignoring stale replies, any outstanding sign-outs and the decisions about earlier work. Account libraries normally live in `glean-<account ID>`. The service worker cache holds only shared app files and public examples.

An earlier installation may already have work in `glean`. It predates all account identities, so an email check alone cannot establish who made that work. After sign-in the learner can claim the existing library or leave it for later. Accepting records the owner in one IndexedDB transaction. The owner uses that database in place, avoiding a full copy of the recordings. If the owner already started a separate library, the app brings that material into `glean`. Other accounts continue using their own databases. Clearing browser storage removes the device record and the recordings together.

For a delayed claim, Glean matches languages by ID first. It uses a name only when the match is unique on both sides. If the learner restored a backup and edited the same lesson independently, the claim keeps both versions with their pictures, recordings and transcript links. A practice score alone does not create a second lesson.

The transfer records completed work in the source library so it can resume after an interruption. An unfinished recording stays there until its parts can be copied together. Glean removes the source only after a successful transfer with exclusive access. If another tab is still writing, close that tab and reopen Glean to finish. Browsers without Web Locks keep the source copy.

## What the pilot stores

The browser keeps an IndexedDB library per account. A language can have many lessons. Each lesson has a level, ordered items and a list of items currently on the table. Each item keeps its reminder, optional written form, note, picture, recordings and preferred take. Practice can change a flag, quiz score or personal recall history. Only a speaker check verifies the exact spelling recorded at that time.

Words, Routines and Stories use the same records. The learner picks a level when creating a lesson and can work at any level at any time. A routine can have several tellings of the same steps. A story keeps the recording, transcript lines and their timestamps. A word saved from the story keeps a reference to the relevant line and a copy of its context.

### Import from Immerse

The [importer](../apps/app/src/lib/immerse.ts) reads the ZIP directory locally. It groups entries by level, plan, full lesson folder and full item folder. Numbers set the order but can repeat. Within an item, the take number pairs each recording with its `.lrc` transcript. The preview checks repeated files by content, counts identical copies once and leaves conflicts out. The learner chooses the language and lessons before any library writes.

Levels 1–3 map to Words, Routines and Stories. Item labels become cues. The first recording supplies the primary take, with any other transcriptions in the item's notes. Each story take keeps its own timed lines. All text starts unchecked. The original audio and animated GIFs survive intact. Still images go through the usual picture conversion. Loose Markdown notes and questions stay in the ZIP.

The [save step](../apps/app/src/lib/immerse-save.ts) stages media one file at a time under the sync lock, then publishes the selection in one transaction. Lesson IDs derive from the destination language, level, plan and lesson folder. A repeat import skips matching lessons in full, preserving corrections and deleted takes. A renamed source folder counts as a new lesson.

[Import recovery](../apps/app/src/lib/immerse-recovery.ts) stores the original lesson selection, destination and a digest of the ZIP in the account's IndexedDB database. Reselecting a file verifies SHA-256 digests of consecutive 4 MiB slices in order. Glean keeps no second copy of the ZIP. Each saved media file and its size marker commit together. Sync can publish an overlapping file only after checking its content. Unrelated pulls leave the import alone. Publication removes the job and its markers in the same transaction as the lesson rows.

An intentional cancellation or discard rechecks all library references before removing temporary files. On startup, browsers with Web Locks also clean up unpublished media from older builds. Those files predate archive verification, so the old import must start again. On browsers without Web Locks, Glean waits for an explicit resume or discard before treating a saved attempt as interrupted.

### Recordings and backups

The [recorder](../apps/app/src/lib/recorder.svelte.ts) starts another encoder on the same microphone when a part reaches 32 MiB or one hour of recording time. Pauses do not advance the clock. Blocked browser events and final encoder output can take the file past those thresholds. Each encoder finishes its own playable container. Glean saves the parts in order as takes on a word or step, or as separate tellings in a story. Each write replaces its recovery draft in one durable transaction. If a browser delivers a single part over 256 MiB, the learner can download the audio from recovery. Imported files still have a 256 MiB limit.

A full `.glean` backup includes languages without lessons and personal practice history. Finish or recover recordings before exporting, since unfinished takes stay on the device. Bundled media travel by path. A backup carries no authorization to train a model or publish any material.

- Small exports use a version 2 ZIP with `library.json` and the original media under `media/`. Glean also reads version 1. Version 2 adds routine variants, transcripts and checked writing.
- More than 32 MiB of media or a file list or manifest beyond the ZIP limits selects [version 3](../apps/app/src/lib/large-backup.ts). It requires an updated reader. The file starts with `GLEAN3` and a newline, then eight hexadecimal digits for the UTF-8 index length and 64 for its SHA-256 digest. The JSON index lists each file’s ID, type, byte count and SHA-256. The original files follow in that order. Limits are 64 MiB for the index, 48,000 files, 256 MiB per file and 10 GiB of media. Browser download limits and free device space still apply.
- Restore reads a version 3 file in slices. It validates all media, including those already present, and stages needed files under the sync lock. Only the final transaction publishes the restored rows. A failed restore can leave unreferenced staging files for sync to clean up. Export checks that the library revision stayed constant while it read the files.

## Spaced recall

[Recall](recall.md) uses a separate schedule for understanding a word and producing it. Practice uses the selected recording, written form, photo and reminder without copying any media. Each item can hold up to eight recent attempts per direction, including the resulting memory state. The scheduler runs offline. A self-assessment can never mark an expression as checked.

## Cloud sync

Sync is an account’s private replica of its library. New account libraries start with sync enabled in the IndexedDB creation transaction. A pause persists per account on that device. Existing local-only libraries and claims of pre-account work stay local until explicitly enabled. The account ID selects both the browser library and the owner in D1. The [Worker](../apps/api/src/sync.ts) requires a valid same-origin session, checks the expected opaque account ID on each request and does not read the email address. No third-party script, public bucket or model receives the recording. This is managed cloud storage, **not end-to-end encryption**. The operator can associate an account with its data. Anyone who controls the sign-in mailbox can authorize a new device.

The [sync engine](../apps/app/src/lib/sync-engine.ts) reads only committed languages, lessons, items, clips and their media. Browser preferences, sign-in state, trash, raw recording drafts and unfinished transfers stay local. The sample files ship with the app. Sync keeps the references and any learner edits.

1. The browser saves edits in IndexedDB first. It batches changes while the app is open and checks on reconnect, when returning to the app, on demand and about once a minute while visible. A Web Lock serializes attempts in one browser. A local generation check prevents a late download from overwriting a newer edit. Local access and exports work during outages.
2. Each account has a revision number in D1. A revision points to a gzip-compressed JSON manifest in private R2. Each saved revision sends a full manifest and its list of required content hashes. A clean poll reads just the head. Files are split at 4 MiB and deduplicated within an account by SHA-256. Changed text does not re-upload existing recordings. The Worker verifies uploads. The client verifies each download and validates the manifest against the backup schema.
3. Each browser keeps the last common revision. When remote changes arrive, the [merge](../apps/app/src/lib/sync-merge.ts) matches stable IDs. It combines independent edits, adds quiz deltas and merges dated Recall attempts by ID. Incompatible content edits keep both full lessons, with new IDs and repaired references for the remote copy. A deletion wins over unchanged data. An edited lesson survives concurrent deletion. Local layout or language naming wins if both devices change it.
4. Downloads stage outside the visible library. The new rows and common ancestor change in one transaction after their bytes arrive. Uploads become visible only after a D1 batch checks the expected revision, required blocks and quota. A competing commit triggers another pass. A per-device write receipt and local pending snapshot reconcile lost responses without counting a practice answer twice. Retrying sends current work, including any subsequent deletion.
5. Deletions propagate. An obsolete R2 object loses its readable D1 mapping before cleanup. Unpublished uploads expire after 24 hours and are collected on subsequent account activity. Random object keys keep old cleanup retries separate from re-uploads. Pausing or signing out preserves existing local and cloud copies. There is no version history or automatic backup.

The pilot allows 5 GiB of committed objects per account, up to 24,000 media blocks, 256 MiB per file, a 32 MiB uncompressed manifest and 256 publishing browser IDs. D1 reservations cap staged plus live data at 5.5 GiB and 30,000 blocks. Large replacements near the limit can require a separate deletion pass. Preserve and check a backup before freeing space. See [release operations](releases.md) for deployment and cleanup.

The sync head and commit return committed object bytes and the account limit in `X-Glean-Used-Bytes` and `X-Glean-Limit-Bytes`. Staged and retired objects are excluded. The manifest also caps the combined sizes of the individual media files, including duplicates. Settings and MCP report the larger of these two counts once the manifest is available. Warnings start at 80% and 95%. The last reading is cached per account for offline use. Pending edits can change usage on the next sync.

Generated model files have their own private R2 prefix, `ml/v1/<account ID>/`. Jobs should use [modelObjectKey](../apps/api/src/model-storage.ts) with an opaque identifier for each embedding, checkpoint or intermediate result. The MCP storage query totals their object sizes on demand. These files stay outside the library manifest, backups and the 5 GiB allowance. No training job runs as part of sync.

## Agents and custom clients

[Connect an app](assistants.md) · [Client reference](mcp.md) · [Server](../apps/api/src/mcp.ts) · [Authorization](../apps/api/src/oauth.ts)

The [MCP SDK](https://ts.sdk.modelcontextprotocol.io/v2/serving/http) handles Streamable HTTP at `/api/mcp`. Clients discover the tools, schemas and optional prompts at runtime. They can work directly in a learner’s synced library or use the draft inbox. The [example client](../examples/glean.mjs) illustrates how a custom UI can use the same service.

A [library operation](../apps/api/src/agent-registry.ts) resolves the account from the access token, reads the current cloud revision and validates its manifest. Library mutations require `expectedRevision` and publish through the same D1 transaction as browser sync. An outdated edit fails with `conflict`. The caller can fetch the new state before resubmitting. Media travels separately in content-addressed blocks. An agent can stage a multipart recording without creating a half-uploaded item. Browser and server use the same validation, transcript edits, Recall scheduling and listening quiz logic. An answer updates practice history. A speaker check records separate evidence for the exact wording a speaker confirmed.

### Authorization

Glean publishes [OAuth resource and authorization server metadata](https://modelcontextprotocol.io/specification/latest/basic/authorization). A public client registers an exact callback for ChatGPT, Claude, a hosted HTTPS client or a local app on a loopback port. Glean checks the callback against the registration and derives its label from the destination. It never fetches third-party client metadata. The browser must present the original request cookie, a verified session and an explicit decision within ten minutes. The authorization code lasts two minutes. Token exchange binds the S256 verifier, issuer, client and MCP resource. Every grant has the single scope `library:manage`. Older connections must reauthorize.

D1 stores hashes of the opaque credentials. Access lasts up to an hour. Clients registered for refresh can rotate a refresh token within 30 days, for at most 180 days from approval. Reuse revokes the connection. A sign-out ends that browser session. Disconnecting in Settings ends the external grant.

A connected client has full access to the synced language data, including downloads, edits and deletions. Local changes appear after the device syncs. Login sessions and the list of connected apps are managed through the signed-in browser. The example exporter separates speaker checks from personal practice results. No hosted model or training job runs as part of this service.

### Optional review

An account can have 25 pending drafts with 1–100 entries apiece. A normalized payload fingerprint within that account makes retries return the same link. A draft expires seven days after creation. Listing drafts or sending another clears expired rows. Discard removes the draft. Successful acknowledgement erases the proposed text and leaves a receipt until expiry. The account can have up to 500 pending drafts and receipts combined.

The app and MCP share the same duplicate hints. They preserve accents and let the learner keep homonyms. A custom client can read, edit on acceptance, save or discard a proposal. Saving through MCP checks the library revision, draft availability and browser lease, publishes the lesson and clears the draft contents in one transaction.

In the browser, a 90-second claim prevents competing saves. One IndexedDB transaction writes the lesson and its items, including a new language if needed. Stable keys protect edits on retry. A failed local save releases the claim, and an interrupted claim times out. If the final acknowledgement was lost, reopening the review or inbox can finish it once the claim expires. Accepted lessons follow normal backup, sync, offline and speaker-check rules.

## Design for later reuse

Treat a project as a boundary for access and reuse. A language has a stable identity, with optional catalog references, private aliases and a working spelling. UI, study, helper and translation languages are independent choices. No fixed pivot language is required.

1. **Words and expressions.** Attach the learner’s prompt to a natural response. A photo of a dog can elicit a full sentence. The picture alone cannot establish the boundaries or meaning of a word.
2. **Cultural routines.** Keep step order and related questions, answers and alternate phrasings. Reuse existing examples in a routine without moving them out of vocabulary practice.
3. **Stories.** Retain the original and its context. A selected span can be practiced as a word, then opened inside the story again.

These are activities within one library. Track practice per learner. Persist the original source and the exact revision of each checked claim. Distinguish a transcript, an explanation and a translation in a specific direction. A practice hit, an automated suggestion and a human check have different evidentiary value.

## Later work

- **Practice with the original audio.** Let a learner select a phrase in a story and practice that excerpt as a word or routine step. Keep a link back to the full recording.
- Package the shared app for mobile with Capacitor. Validate native recording interruptions, local files, SQLite and restore on an iPad before a field rollout.
- Add project membership and explicit reuse permissions before sharing or processing another person’s library. Account sync by itself grants neither permission.
- Queue only permitted processing. A first experiment can find other occurrences of a marked sound in a different recording. Evaluate on held-out stories, keep outputs traceable and let the learner confirm matches.
- Keep a portable collection of examples and reviewed translations for future tools. Full manuscript editing and bulk translation are outside the learning app.
