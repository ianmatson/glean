# Glean architecture

Glean helps a learner prepare material, work with a speaker and practice privately. Some languages have no online resources or agreed spelling. A learner can save a recording immediately and add a written form later.

## Deployment boundaries

| Hostname | Build input | Responsibility |
| --- | --- | --- |
| `glean.ianm.app` | `apps/marketing/dist` | Public site with a link to the learning app |
| `app.glean.ianm.app` | `apps/app/dist` and `apps/api/src/index.ts` | Local lessons, offline review and the same-origin API under `/api` |

Each [Workers Custom Domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/#certificates) has its own build and exact hostname. The nested app hostname receives its own certificate when connected. The marketing site has no API or lesson data bindings. An API request goes to Hono before any app navigation fallback.

In the first release, the browser stores the learner’s material locally. Visiting either hostname must never trigger a background upload of a user’s recordings. The API reports liveness only. A browser’s storage can be cleared, so an offline copy on one device is still a single copy.

## What survives a lesson

Treat a project as a boundary for access and reuse. A language has a stable identity, with optional catalog references, private aliases and a working spelling. UI, study, helper and translation languages are independent choices. No fixed pivot language is required.

1. **Words and expressions.** Attach the learner’s prompt to a natural response. A photo of a dog can elicit a full sentence. The picture alone cannot establish the boundaries or meaning of a word.
2. **Cultural routines.** Keep step order and related questions, answers and alternate phrasings. Reuse existing examples in a routine without moving them out of vocabulary practice.
3. **Stories.** Retain the original and its context. A selected span can be practiced as a word, then opened inside the story again.

These are activities within one library. Track practice per learner. Persist the original source and the exact revision of each checked claim. Distinguish a transcript, an explanation and a translation in a specific direction. A practice hit, an automated suggestion and a human check have different evidentiary value.

## Later work

- Package the shared app for mobile with Capacitor. Validate native recording interruptions, local files, SQLite and restore on an iPad before a field rollout.
- Add authenticated project access, permissions and conflict-aware sync before remote writes. Store revisions in D1 and original media in private R2. Check hashes and retry interrupted uploads without duplicating clips.
- Queue only permitted processing. A first experiment can find other occurrences of a marked sound in a different recording. Evaluate on held-out stories, keep outputs traceable and let the learner confirm matches.
- Keep a portable collection of examples and reviewed translations for future tools. Full manuscript editing and bulk translation are outside the learning app.
