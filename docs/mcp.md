# Build a client for Glean

Glean’s MCP server reads and writes the signed-in learner’s synced library. A custom practice screen can play a recording, reveal the answer and update the same schedule the learner sees in Glean. A device that’s offline keeps working with its local copy until it syncs.

**Endpoint** · `https://app.glean.ianm.app/api/mcp` · Streamable HTTP · OAuth scope `library:manage`

## Try the Node client

From the repository root with Node 24 or later, run the [example client](../examples/glean.mjs).

```sh
npm ci
node examples/glean.mjs
```

Open the printed link on the same computer and approve access. The example lists the languages and lessons, then disconnects. To build your own interface, import `connectGlean` in a Node process behind it. Keep the connection open for the session. This example prints the number of ready cards in each language.

```js
import { connectGlean, listLibrary } from './examples/glean.mjs'

const glean = await connectGlean()
try {
  const { languages } = await listLibrary(glean)
  for (const language of languages) {
    const { recall } = await glean.call('get_progress', { languageId: language.id })
    console.log(language.name, recall.due, 'due,', recall.fresh, 'new')
  }
} finally {
  await glean.close()
}
```

The example uses the MCP SDK for discovery, dynamic client registration, PKCE and token exchange. It listens on a temporary `127.0.0.1` port for the OAuth callback, keeps tokens in memory and revokes the grant on `close()`. Pass an `authorize(url)` callback to `connectGlean` to open the sign-in link from your app. Each connection has full access to the synced library. See [connecting from chat](assistants.md) for setup and disconnection.

For a hosted UI, run the MCP client on your server. Register its exact HTTPS return address, for example `https://learn.example.org/oauth/callback`. Use a DNS host and callback path without a query or fragment. Glean shows the learner the callback host. Use the same URI at registration, authorization and token exchange. Send the MCP endpoint as the OAuth resource. Keep state and PKCE verifiers per session. The API expects requests from the client backend. A cross-origin browser cannot call the tools directly.

## Requests and revisions

| Example client | Behavior |
| --- | --- |
| `glean.call(name, args)` | Returns the tool’s `structuredContent`. Use for reads, staging uploads and sending or discarding drafts. |
| `glean.revision()` | Calls `get_revision`. Compare it with your cached revision to decide when to refresh. |
| `glean.call('get_storage_usage', {})` | Returns `revision`, `library` and `models`. Library usage includes `usedBytes`, `limitBytes` and `warning` (`null`, `low` at 80%, `critical` at 95%). Generated files have a separate `totalBytes` and `bytes` breakdown by `embedding`, `checkpoint` and `intermediate`. |
| `glean.write(name, args, revision)` | Sends `expectedRevision` with a library change. Returns the result and new `revision`. |

With a raw SDK client, call `client.listTools()` for the current input schemas. Use `client.callTool({ name, arguments: args })`, check `isError` and read `structuredContent`. The `content` array also carries a text representation and any inline media. The example helper throws on a tool error and exposes `error.code` and `error.currentRevision` when supplied.

A revision covers the **whole library**. Use the revision that produced the view the learner edited. Serialize writes and use each returned revision for the next change, including each practice answer. On `conflict`, reload the affected data and reconcile the change. If a request times out, check whether the change landed before repeating it. A second attempt could count a quiz answer twice.

## Library

Start with `get_library`. Use the selected language’s `id` as `languageId` in `list_lessons`. For paginated tools, start at `offset: 0` and pass each `nextOffset` until it’s `null`. Pages default to 30 results and accept a `limit` up to 100. If the revision changes between pages, refresh before combining them.

### Read and edit

- `get_library` returns `languages` and overall counts. `list_lessons` returns `lessons`, optionally filtered by `languageId`, `level` or a title `query`. `get_lesson({lessonId})` returns lesson details and a page of `items`. `get_item({itemId})` reveals all takes, the preferred recording, inherited cue and photo, saved context and recent attempts.
- `search_library` returns `items` matching a query across cues, expressions, notes and transcripts. Search tolerates rough spellings. Optionally filter by language, lesson, stage, `recorded`, `flagged`, `checked`, `missed` or `oftenMissed`. The last two distinguish any quiz miss or a current Recall miss from more quiz misses than successes.
- `create_language` takes a name and reuses a unique matching language. `rename_language` takes `languageId` and `name`. New work belongs in a learner’s own language. The bundled sample can be removed as a unit.
- `create_lesson` takes `title`, `level` (`words`, `routines` or `stories`) and either `languageId` or `language`. `update_lesson` can change the title, destination, speaker or description. Use `table` for the active row of cards, `order` for all primary items in order. Alternate passes follow their steps.
- `add_items` appends up to 250 entries and returns `itemIds` in input order. `update_items` takes up to 250 `edits`, each with `itemId` and the fields to change. Choose a preferred recording with `mainClipId` or use `null` for the newest. `add_routine_pass` takes `lessonId` and `name` with optional `entries` in step order. Each returned link pairs a `stepId` with a new `itemId`.
- `delete_from_library` takes `kind` (`language`, `lesson`, `item` or `pass`) and `id`. For a pass include `lessonId`. Deletions include child records and their files and propagate to other devices.

```js
const { revision } = await glean.call('get_library')
const session = await glean.write('create_lesson', {
  languageId, level: 'routines', title: 'Making tea',
  entries: [{ cue: 'Fill the kettle' }, { cue: 'Pour the water' }],
}, revision)
const saved = await glean.write('update_items', {
  edits: [{ itemId: session.itemIds[0], flagged: true, note: 'Ask for a second telling.' }],
}, session.revision)
```

### Review a proposal

Use `draft_lesson` to propose up to 100 words or steps and obtain a `draftId` and `reviewUrl`. Use `list_drafts` to refresh the inbox separately from the library revision. Call `get_draft` with `draftId` and an optional `languageId` to flag possible repeats. `save_draft` takes `draftId` and `expectedRevision`, with optional destination, title, final entries and `skipRepeats`. Approval publishes the lesson and consumes the draft together. If a browser is already saving it, reload the inbox after the handoff. `discard_draft` only needs `draftId`.

### Export examples

Call `export_examples` with an optional `languageId`, `lessonId`, `checkedOnly` or `recordedOnly`. Include bundled lessons with `includeSamples: true`. Each result in `examples` is a word, step, individual story line or untranscribed recording. Join it to its entry in `sources` by `itemId` for the original cue, context and clips. Use `read_media` to fetch each take. A cue is a prompt, and a check applies to exact wording. Neither asserts a word-for-word translation or verified audio alignment. Learner scores stay out of the export.

## Recall and quizzes

[Practice tools](../apps/api/src/agent-practice.ts) take a `languageId` and an optional `lessonId` when choosing material. The [Recall scheduler](recall.md) runs on the server. Your client presents the prompts and collects the learner’s own ratings.

```js
async function practice(glean, languageId, showCard) {
  const round = await glean.call('get_recall_queue', {
    languageId, limit: 5, includeAnswers: true,
  })
  let revision = round.revision
  for (const card of round.queue) {
    // Ask first, reveal on request, then collect a rating. Return null to skip.
    const grade = await showCard(card.front, card.answer, card.intervalsMs)
    if (grade == null) continue
    const saved = await glean.write('grade_recall', { prompt: card.prompt, grade }, revision)
    revision = saved.revision
  }
  return glean.call('get_progress', { languageId })
}
```

- `get_recall_queue` deals up to ten cards, due before new, with one version of each routine step per round. Pass up to 100 `skipItemIds` to omit cards. The default response hides answers. Call `get_item` with `prompt.itemId` to reveal one, or preload `answer` as above.
- For `listen`, play `front.clipId` via `read_media` or show `front.expression` when there’s no recording. For `say`, show `front.cue` and the available `front.picture`. A recording can stand alone without a spelling.
- Pass `prompt` unchanged to `grade_recall`. Use `again` for forgotten, `hard` for remembered with effort and `good` for remembered right away. A miss can return a `retry` prompt for one corrective try after other cards. If you get `stale_prompt`, fetch a new round. A card may already have been graded or its content may have changed.
- `get_progress` reports content coverage, quiz totals, new and due counts, upcoming reviews and up to 20 difficult items. `nextAt` is a Unix timestamp in milliseconds. `intervalsMs` gives delays for the three grades.
- `get_quiz_round` returns up to 20 listening questions with two to six choices. Set `answers` to `pictures` or `words`. Play the `clipId` and keep `targetId` hidden. Call `record_quiz` once with `{ itemId: targetId, right: firstChoiceId === targetId }`. A reveal counts as a miss. Quiz totals and Recall grades are separate. Neither verifies a word.

## Stories and speaker checks

A Stories lesson can hold several tellings. Each telling is an item with its own recording and transcript. [Story tools](../apps/api/src/agent-story.ts) use its `itemId`.

```js
const story = await glean.write('add_story', {
  lessonId, cue: 'At the market',
  lines: [{ text: 'Água, por favor.', at: 1.25 }],
}, revision)

const word = await glean.write('save_story_word', {
  itemId: story.itemId, lineId: story.lines[0].id, phrase: 'Água', cue: 'Water',
}, story.revision)
```

`word.itemId` identifies the saved vocabulary item. It keeps the source line, time and original context even if the transcript changes. A repeated expression in the same story lesson reuses the saved word. Set `markOnly: true` to mark a phrase for later, then supply `markId` instead of `phrase` to keep it. For repeated phrases, pass `from` and `to` as zero-based UTF-16 offsets, with `to` excluded.

`get_transcript` pages through the telling’s lines. Each line has an ID, text, `at` in seconds or `null`, `marks` and `checkedAt`. Send `edit_transcript` an `itemId` and an array of up to 100 `edits`. They run in order and save together. The response includes `updated` lines and `removed` line IDs.

| `op` | Other fields |
| --- | --- |
| `insert` | `text`, optional `at` and `beforeLineId`. Omit the latter to append. |
| `edit` | `lineId` and either or both of `text` and `at`. Use `at: null` to clear a time. |
| `split` | `lineId`, UTF-16 `offset` and optional `at` for the new line. |
| `join` | `lineId` of the line to merge into its predecessor. |
| `remove_mark` | `lineId` and `markId`. The saved word remains in the library. |
| `delete` | `lineId`. Saved words retain their original context. |

Use `record_speaker_check` only when a speaker has explicitly confirmed the exact wording. Send `{ itemId, exactText, confirmedBySpeaker: true }` for a written expression. Include `lineId` for a transcript line. A mismatch returns `text_mismatch`. Changing the wording clears its check. To retract a check, send the same current text with `confirmedBySpeaker: false`.

## Recordings and photos

[Media tools](../apps/api/src/agent-media.ts) take one selector for `read_media` or `remove_media`.

| Selector | File |
| --- | --- |
| `{ clipId }` | A recording |
| `{ itemId }` | The item’s photo |
| `{ lessonId, photoIndex }` | A lesson photo, indexed from zero |
| `{ mediaId }` | A stored file referenced by `{ kind: 'blob', id }` |

`read_media` returns up to 1 MiB per request. Start at byte `offset: 0` and follow `nextOffset`. Decode each `data` field separately from base64, then join the bytes. Bundled examples return a `url`. A raw SDK client can request `inline: true` for a complete small image or audio file and read the attachment from `content`. The example helper exposes an inline result as `attachment`.

To add a recording, pass a Node `Buffer` and its MIME type. `stage_media_part` accepts 4 MiB of raw bytes per part, with a shorter final part allowed. Keep the hashes in order. Only `attach_media` changes the revision.

```js
async function attachRecording(glean, itemId, bytes, type, revision) {
  const block = 4 * 1024 * 1024
  if (bytes.length <= block) {
    const data = bytes.toString('base64')
    return glean.write('attach_media', { itemId, type, data }, revision)
  }
  const hashes = []
  let offset = 0
  while (offset < bytes.length) {
    const data = bytes.subarray(offset, offset + block).toString('base64')
    const part = await glean.call('stage_media_part', { data })
    hashes.push(part.hash)
    offset += block
  }
  return glean.write('attach_media', { itemId, type, hashes }, revision)
}
```

The file limit is 256 MiB. An audio upload adds a new take. Set `prefer: false` to keep the existing practice take. Optionally include `seconds`. To attach a photo, supply `lessonId` to append to a lesson or `itemId` for an item. Replacing an existing item photo requires `replace: true`. `remove_media` deletes one file and keeps the item and transcript.
