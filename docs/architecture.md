# Glean architecture

Glean helps a learner prepare material, work with a speaker and practice privately. Some languages have no online resources or agreed spelling. A learner can save a recording immediately and add a written form later.

## Deployment boundaries

| Hostname | Build input | Responsibility |
| --- | --- | --- |
| `glean.ianm.app` | `apps/marketing/dist` | Public site with a link to the learning app |
| `app.glean.ianm.app` | `apps/app/dist` and the compiled `apps/api/dist/index.js` | Email sign-in, account-specific local lessons, offline review and the same-origin API under `/api` |

Each [Workers Custom Domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/#certificates) has its own build and exact hostname. The nested app hostname receives its own certificate when connected. The marketing site has no API or lesson data bindings. An API request goes to Hono before any app navigation fallback.

## Accounts and local libraries

The homepage demo plays bundled public examples. Everyone entering the learning app signs in the same way, including people following a link to the sample lesson. The first sign-in on a browser requires a connection. A learner can keep recording and practicing offline on a previously authorized device.

1. The browser posts an address to `/api/auth/code`. The Worker sends a six-digit code from `signin@glean.ianm.app` through Cloudflare Email Service. Both new and returning users see the same response. A one-time cookie binds the code to that browser.
2. The browser posts the address and code to `/api/auth/verify`. D1 consumes a successful code once. Only then does the Worker find or create the account by verified email. A random account ID stays stable across sign-ins. The Worker sets an opaque, host-only session cookie and returns the ID and address.
3. `GET /api/auth/session` returns the current account or an explicit null. A temporary network or server failure leaves an existing offline session usable. The service worker caches the app files and sample assets and excludes every API request.
4. `POST /api/auth/logout` revokes the session for the specified account. The app locks locally when signed out and preserves the library. A delayed sign-out from a different account cannot revoke the new account’s session.

Use the opaque account ID to select local storage. Keep identity separate from the people in a recording. While waiting for a code, a tab remembers the address in session storage so the learner can switch to their mail app. Glean never inserts the account address into a lesson or exported backup. The email service receives the destination and message. The Worker stores the verified email, ID and creation time in D1. Session records contain a token digest, account ID and expiration. A database read alone does not expose a valid session cookie or a usable sign-in code.

For the pilot, codes last ten minutes and allow five guesses. Requesting a fresh code replaces the previous one. Sends are limited to one per minute and six per hour per address, with a total of 90 per rolling day for Glean. The Worker also applies a short per-IP limit at the edge. Code rows retain address and browser digests for throttling. New send requests prune rows older than a day and expired sessions. The sign-in cookie expires after 180 days. Sign back in when connected if the server session has expired.

Local access assumes a trusted browser profile. Account selection and sign-out do not encrypt files on the device. Protect the device, browser profile, mailbox and exported backups accordingly. The server cannot recover lessons after browser storage is lost. There is no API that accepts recordings, lesson contents or practice results.

### Moving from the first release

The `glean-device` database stores the current account ID, a counter for ignoring stale replies, any outstanding sign-outs and the decisions about earlier work. Account libraries normally live in `glean-<account ID>`. The service worker cache holds only shared app files and public examples.

An earlier installation may already have work in `glean`. It predates all account identities, so an email check alone cannot establish who made that work. After sign-in the learner can claim the existing library or leave it for later. Accepting records the owner in one IndexedDB transaction. The owner uses that database in place, avoiding a full copy of the recordings. If the owner already started a separate library, the app brings that material into `glean`. Other accounts continue using their own databases. Clearing browser storage removes the device record and the recordings together.

For a delayed claim, Glean matches languages by ID first. It uses a name only when the match is unique on both sides. If the learner restored a backup and edited the same lesson independently, the claim keeps both versions with their pictures, recordings and transcript links. A practice score alone does not create a second lesson.

The transfer records completed work in the source library so it can resume after an interruption. An unfinished recording stays there until its parts can be copied together. Glean removes the source only after a successful transfer with exclusive access. If another tab is still writing, close that tab and reopen Glean to finish. Browsers without Web Locks keep the source copy.

## What the pilot stores

The browser keeps an IndexedDB library per account. A language can have many lessons. Each lesson has a level, ordered items and a list of items currently on the table. Each item keeps its reminder, optional written form, note, picture, recordings and preferred take. Practice changes a flag or score. Only a speaker check verifies the exact spelling recorded at that time.

Words, Routines and Stories use the same records. The learner picks a level when creating a lesson and can work at any level at any time. A routine can have several tellings of the same steps. A story keeps the recording, transcript lines and their timestamps. A word saved from the story keeps a reference to the relevant line and a copy of its context.

A `.glean` backup is a ZIP archive. Version 2 adds routine variants, transcripts and checked writing. The app also reads version 1 files. `library.json` holds the records and media references. The `media/` directory holds user pictures and audio, with SHA-256 checksums recorded in the manifest. Sample media refer to the bundled files by path. A full backup includes languages without lessons and personal practice history. Finish or recover recordings before exporting, since unfinished takes stay on the device. A backup carries no authorization to train a model or publish any material.

## Design for later reuse

Treat a project as a boundary for access and reuse. A language has a stable identity, with optional catalog references, private aliases and a working spelling. UI, study, helper and translation languages are independent choices. No fixed pivot language is required.

1. **Words and expressions.** Attach the learner’s prompt to a natural response. A photo of a dog can elicit a full sentence. The picture alone cannot establish the boundaries or meaning of a word.
2. **Cultural routines.** Keep step order and related questions, answers and alternate phrasings. Reuse existing examples in a routine without moving them out of vocabulary practice.
3. **Stories.** Retain the original and its context. A selected span can be practiced as a word, then opened inside the story again.

These are activities within one library. Track practice per learner. Persist the original source and the exact revision of each checked claim. Distinguish a transcript, an explanation and a translation in a specific direction. A practice hit, an automated suggestion and a human check have different evidentiary value.

## Later work

- Package the shared app for mobile with Capacitor. Validate native recording interruptions, local files, SQLite and restore on an iPad before a field rollout.
- Add project membership, reuse permissions and conflict-aware sync before remote lesson writes. Store revisions in D1 and original media in private R2. Check hashes and retry interrupted uploads without duplicating clips. Scope every operation to the authenticated account and project. Keep email addresses out of exported data and model inputs.
- Queue only permitted processing. A first experiment can find other occurrences of a marked sound in a different recording. Evaluate on held-out stories, keep outputs traceable and let the learner confirm matches.
- Keep a portable collection of examples and reviewed translations for future tools. Full manuscript editing and bulk translation are outside the learning app.
