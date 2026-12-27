import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkRows } from '../../app/src/lib/library-format.ts'
import type { Line } from '../../app/src/lib/types.ts'
import { storyTools } from '../src/agent-story.ts'
import { addItem, type Rows } from '../src/agent-tools.ts'
import { fixture } from './agent-fixture.ts'

const base = { createdAt: 1, updatedAt: 2, sample: false }
function setup() {
  const rows: Rows = {
    languages: [{ id: 'language', name: 'Test', ...base }],
    lessons: [
      { id: 'story', languageId: 'language', title: 'A story', level: 'stories', table: [], ...base },
      { id: 'words', languageId: 'language', title: 'Words', level: 'words', table: [], ...base },
    ],
    items: [], clips: [],
  }
  const call = fixture(rows, storyTools)
  const add = async (...lines: { text: string, at?: number | null }[]) =>
    await call('add_story', { lessonId: 'story', lines }) as { itemId: string, lines: Line[] }
  return { rows, call, add }
}

test('A telling can start without audio. Its transcript is paginated and edits retain the IDs of surviving lines', async () => {
  const { add, call, rows } = setup()
  await assert.rejects(call('add_story', { lessonId: 'words' }), { code: 'invalid_lesson' })
  await assert.rejects(add({ text: 'one', at: -1 }))
  const { itemId, lines } = await add({ text: 'One two', at: 0 }, { text: 'end.' })
  assert.equal(lines[0]?.at, 0)
  assert.equal(lines[1]?.at, null)
  assert.equal(rows.items[0]?.kind, 'telling')
  assert.equal(rows.items[0]?.mainClipId, null)
  const first = await call('get_transcript', { itemId, limit: 1 })
  assert.equal(first.nextOffset, 1)
  assert.deepEqual(first.results, [lines[0]])
  const last = await call('get_transcript', { itemId, offset: first.nextOffset })
  assert.equal(last.nextOffset, null)
  assert.deepEqual(last.results, [lines[1]])

  const { updated } = await call('edit_transcript', { itemId, edits: [
    { op: 'split', lineId: lines[0]!.id, offset: 3, at: 1.5 },
    { op: 'insert', beforeLineId: lines[1]!.id, text: 'middle', at: 2 },
    { op: 'insert', text: 'after' },
  ] }) as { updated: Line[] }
  assert.deepEqual(updated.map(line => line.text), ['One', 'two', 'middle', 'after'])
  assert.equal(updated[1]?.at, 1.5)
  const secondId = updated[1]!.id
  const result = await call('edit_transcript', { itemId, edits: [
    { op: 'join', lineId: secondId },
    { op: 'delete', lineId: updated[2]!.id },
  ] })
  assert.deepEqual(result.removed, [secondId, updated[2]!.id])
  assert.deepEqual(rows.items[0]?.lines?.slice(0, 2), lines)
  assert.deepEqual(checkRows(rows, new Map()), rows)
})

test('Transcript edits are atomic. A changed line loses its speaker check, a timestamp-only edit keeps it', async () => {
  const { rows, call, add } = setup()
  const { itemId, lines } = await add({ text: 'word' })
  const lineId = lines[0]!.id
  const check = { itemId, lineId, exactText: 'word', confirmedBySpeaker: true }
  const checked = await call('record_speaker_check', check)
  assert.ok(checked.checkedAt)
  assert.equal(rows.items[0]?.checked, undefined)
  const edit = async (...edits: object[]) => call('edit_transcript', { itemId, edits })
  await edit({ op: 'edit', lineId, at: 1 })
  assert.equal(rows.items[0]?.lines?.[0]?.checkedAt, checked.checkedAt)
  const before = structuredClone(rows)
  await assert.rejects(edit({ op: 'edit', lineId, text: 'altered' }, { op: 'delete', lineId: 'unknown' }), { code: 'not_found' })
  assert.deepEqual(rows, before)
  await edit({ op: 'edit', lineId, text: 'Word' })
  assert.equal(rows.items[0]?.lines?.[0]?.checkedAt, null)
  await assert.rejects(call('record_speaker_check', check), { code: 'text_mismatch' })
})

test('A word can be marked, kept and used again in another telling. Edits rebase the mark and preserve original context', async () => {
  const { rows, call, add } = setup()
  const source = { text: 'Água, por favor.', at: 1.25 }
  const { itemId, lines } = await add(source)
  const lineId = lines[0]!.id
  const point = { itemId, lineId }
  const highlight = await call('save_story_word', { ...point, phrase: 'Água,', markOnly: true })
  assert.equal(highlight.itemId, null)
  assert.equal(rows.items.length, 1)
  const markId = lines[0]!.marks[0]!.id
  const saved = await call('save_story_word', { ...point, markId, cue: 'Water' })
  assert.equal(saved.expression, 'Água')
  assert.equal(saved.created, true)
  assert.equal(lines[0]!.marks[0]?.itemId, saved.itemId)
  const word = rows.items[1]!
  assert.equal(word.id, saved.itemId)
  assert.equal(word.cue, 'Water')
  assert.equal(word.flagged, true)
  assert.equal(word.checked, undefined)
  assert.deepEqual(word.origin, { itemId, lineId, context: source.text, at: source.at })
  const before = structuredClone(word)
  const other = await add({ text: 'água' })
  const repeat = await call('save_story_word', { itemId: other.itemId, lineId: other.lines[0]!.id, from: 0, to: 4 })
  assert.equal(repeat.itemId, word.id)
  assert.equal(repeat.created, false)

  await call('edit_transcript', { itemId, edits: [{ op: 'edit', lineId, text: 'Uma Água, por favor.' }] })
  const mark = rows.items[0]?.lines?.[0]?.marks[0]
  assert.deepEqual(mark, { id: markId, from: 4, to: 8, itemId: word.id })
  await call('edit_transcript', { itemId, edits: [{ op: 'remove_mark', lineId, markId }, { op: 'delete', lineId }] })
  assert.deepEqual(word, before)
  assert.deepEqual(checkRows(rows, new Map()), rows)
})

test('Reject ambiguous phrases, invalid UTF-16 offsets and a selection overlapping a saved word', async () => {
  const { rows, call, add } = setup()
  const { itemId, lines } = await add({ text: '😀 blue blue sky' })
  const lineId = lines[0]!.id
  const save = (selection: object) => call('save_story_word', { itemId, lineId, ...selection })
  await assert.rejects(save({ phrase: 'blue' }), { code: 'ambiguous_phrase' })
  await assert.rejects(save({ from: 1, to: 7 }), { code: 'invalid_offset' })
  await assert.rejects(save({ from: 0, to: 1000 }), { code: 'invalid_offset' })
  await assert.rejects(save({ from: 2 }), { code: 'invalid_selection' })
  await assert.rejects(call('edit_transcript', { itemId, edits: [{ op: 'split', lineId, offset: 1 }] }), { code: 'invalid_offset' })
  assert.equal(rows.items.length, 1)
  await save({ from: 8, to: 12 })
  await assert.rejects(save({ phrase: 'blue sky' }), { code: 'invalid_selection' })
  assert.equal(rows.items.length, 2)
})

test('Speaker checks need the literal expression, target and explicit human result. A check can be undone', async () => {
  const { rows, call, add } = setup()
  const word = addItem(rows, rows.lessons[1]!, { expression: 'á' })
  const { itemId, lines } = await add({ text: 'á' })
  const args = { itemId: word.id, exactText: word.expression }
  const confirmed = { ...args, confirmedBySpeaker: true }
  await assert.rejects(call('record_speaker_check', args))
  await assert.rejects(call('record_speaker_check', { ...confirmed, exactText: 'a' }), { code: 'text_mismatch' })
  await assert.rejects(call('record_speaker_check', { ...confirmed, itemId }), { code: 'invalid_item' })
  await assert.rejects(call('record_speaker_check', { ...confirmed, lineId: lines[0]!.id }), { code: 'invalid_item' })
  assert.equal(word.checked, undefined)
  const result = await call('record_speaker_check', confirmed)
  assert.deepEqual(word.checked, { text: word.expression, at: result.checkedAt })
  await call('record_speaker_check', { ...args, confirmedBySpeaker: false })
  assert.equal(word.checked, null)
})
