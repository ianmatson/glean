import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checked, type Manifest } from '../../app/src/lib/library-format.ts'
import type { Item, Language, Lesson, Level, Pass } from '../../app/src/lib/types.ts'
import { libraryTools } from '../src/agent-library.ts'
import { practiceTools } from '../src/agent-practice.ts'
import { storyTools } from '../src/agent-story.ts'
import { addItem, itemById, type Context, type Registry } from '../src/agent-tools.ts'

const stamp = { createdAt: 1, updatedAt: 1 }
const invalid = { code: 'invalid_edit' }
type Variant = { pass: Pass, links: { stepId: string, itemId: string }[] }

function setup() {
  const manifest: Manifest = { version: 1, files: [], rows: { languages: [], lessons: [], items: [], clips: [] } }
  const tools = new Map<string, (args: object) => Promise<Record<string, unknown>>>()
  // A failed batch never publishes. Check each successful write against the
  // browser's sync format, including file ownership and cross-row references.
  const register = (write: boolean): Registry['read'] => (name, _description, schema, run) => {
    tools.set(name, async args => {
      const draft = structuredClone(manifest)
      const result = await run(draft.rows, schema.parse(args), { manifest: draft, origin: 'https://example.org' } as Context)
      if (write) Object.assign(manifest, checked(draft))
      else assert.deepEqual(draft, manifest)
      return result
    })
  }
  const registry = { read: register(false), write: register(true) }
  libraryTools(registry)
  storyTools(registry)
  practiceTools(registry)
  const call = <T = Record<string, unknown>>(name: string, args: object = {}) => tools.get(name)!(args) as Promise<T>
  const create = (level: Level, cues: string[], language = 'Test') =>
    call<{ lesson: Lesson, itemIds: string[] }>('create_lesson', {
      language, title: level, level, ...(cues.length && { entries: cues.map(cue => ({ cue })) }),
    })
  const item = (id: string) => itemById(manifest.rows, id)
  function file(id: string, type: string) {
    manifest.files.push({ id, type, size: 2, hashes: ['a'.repeat(64)] })
    return { kind: 'blob' as const, id }
  }
  function take(itemId: string, id: string, createdAt = 1) {
    const media = file('audio-' + id, 'audio/wav')
    manifest.rows.clips.push({ ...stamp, id, itemId, createdAt, source: 'imported', seconds: 2, media })
  }
  return { call, create, manifest, item, file, take }
}

test('Normalized names reuse a unique real language, skip samples and require explicit IDs for ambiguous imports', async () => {
  const { call, create, manifest } = setup()
  const sample: Language = { ...stamp, id: 'sample', name: 'Māori', sample: true }
  manifest.rows.languages.push(sample)
  const { language } = await call<{ language: Language }>('create_language', { name: '  Māori  ' })
  assert.equal(language.name, sample.name)
  assert.equal(language.sample, false)
  assert.notEqual(language.id, sample.id)
  const duplicate = 'MA\u0304ORI'
  assert.deepEqual(await call('create_language', { name: duplicate }), { language })
  const first = await create('words', ['one'], duplicate)
  assert.equal(first.lesson.languageId, language.id)
  const other = await create('words', ['two'], 'Other')
  await assert.rejects(call('rename_language', { languageId: other.lesson.languageId, name: duplicate }), invalid)
  manifest.rows.languages.push({ ...language, id: 'duplicate', name: duplicate })
  await assert.rejects(create('words', ['ambiguous'], language.name), invalid)
  await assert.rejects(call('create_language', { name: language.name }), invalid)
  const exact = await call<{ lesson: Lesson }>('create_lesson', { languageId: 'duplicate', level: 'words', title: 'Exact' })
  assert.equal(exact.lesson.languageId, 'duplicate')
  const page = await call('get_library', { offset: 1, limit: 1 })
  assert.deepEqual(page.languages, [{ ...language, lessonCount: 1 }])
  assert.equal(page.nextOffset, 2)
  assert.deepEqual(page.counts, { languages: 4, lessons: 3, items: 2, clips: 0, mediaBytes: 0 })
})

test('Sample languages stay separate. Only deleting the final sample lesson removes its language', async () => {
  const { call, create, manifest } = setup()
  const { lesson } = await create('words', ['Real'])
  const demo = { ...stamp, id: 'sample', name: 'Test', sample: true }
  manifest.rows.languages.push(demo)
  for (const id of ['a', 'b']) {
    manifest.rows.lessons.push({ ...lesson, id, languageId: demo.id, sample: true })
  }
  await assert.rejects(call('create_lesson', { languageId: demo.id, level: 'words', title: 'Personal' }), invalid)
  await assert.rejects(call('update_lesson', { lessonId: lesson.id, languageId: demo.id }), invalid)
  await assert.rejects(call('update_lesson', { lessonId: 'a', languageId: lesson.languageId }), invalid)
  const remove = (id: string) => call('delete_from_library', { kind: 'lesson', id })
  await remove('a')
  assert.ok(manifest.rows.languages.some(language => language.id === demo.id))
  await remove('b')
  assert.deepEqual(manifest.rows.lessons, [lesson])
  await remove(lesson.id)
  assert.deepEqual(manifest.rows.languages.map(language => language.id), [lesson.languageId])
})

test('Routine variants inherit their step, follow its order and disappear with the pass or step', async () => {
  const { create, call, manifest, file, take, item } = setup()
  const { lesson, itemIds } = await create('routines', ['Fill', 'Pour'])
  const [fill, pour] = itemIds as [string, string]
  const lessonId = lesson.id
  item(fill).image = file('kettle', 'image/jpeg')
  const pass = { lessonId, name: 'Another way' }
  await assert.rejects(call('add_routine_pass', { ...pass, entries: [{}] }), invalid)
  const a = await call<Variant>('add_routine_pass', {
    ...pass, entries: [{ expression: 'a' }, { expression: 'b', cue: 'Pour slowly' }],
  })
  const altFill = a.links[0]!.itemId
  assert.equal(altFill, fill + '-' + a.pass.id)
  const details = await call('get_item', { itemId: altFill })
  assert.equal(details.effectiveCue, 'Fill')
  assert.deepEqual(details.effectiveImage, item(fill).image)
  const update = (patch: object) => call('update_lesson', { lessonId, ...patch })
  await update({ order: [pour, fill], table: [fill, pour] })
  const b = await call<Variant>('add_routine_pass', { lessonId, name: 'Again' })
  assert.deepEqual(b.links.map(row => row.stepId), [pour, fill])
  const view = await call<{ items: Item[], lesson: Lesson }>('get_lesson', { lessonId })
  assert.deepEqual(view.items.map(row => row.stepId ?? row.id), [pour, pour, pour, fill, fill, fill])
  assert.deepEqual(view.lesson.table, [fill, pour])
  const other = await create('words', ['Unrelated'])
  await assert.rejects(update({ order: [fill, altFill] }), invalid)
  await assert.rejects(update({ order: [fill, fill] }), invalid)
  await assert.rejects(update({ table: [pour, pour] }), invalid)
  await assert.rejects(update({ table: other.itemIds }), invalid)

  take(altFill, 'alternate')
  take(fill, 'primary')
  take(b.links[1]!.itemId, 'second')
  const deletion = { kind: 'pass', id: a.pass.id }
  await assert.rejects(call('delete_from_library', deletion), invalid)
  const removedPass = await call('delete_from_library', { ...deletion, lessonId })
  assert.deepEqual(removedPass.removed, { ...deletion, lessons: 0, items: 2, clips: 1, files: 1 })
  assert.deepEqual(manifest.rows.lessons[0]?.passes, [b.pass])
  assert.equal(manifest.rows.items.some(row => row.passId === a.pass.id), false)
  const removedStep = await call('delete_from_library', { kind: 'item', id: fill })
  assert.deepEqual(removedStep.removed, { kind: 'item', id: fill, lessons: 0, items: 2, clips: 2, files: 3 })
  assert.deepEqual(manifest.rows.lessons[0]?.table, [pour])
  assert.deepEqual(manifest.files, [])
  assert.equal(item(b.links[0]!.itemId).stepId, pour)
  assert.equal(item(other.itemIds[0]!).cue, 'Unrelated')
})

test('Deleting a saved word unlinks its mark. Deleting the telling keeps surviving words and their original context', async () => {
  const { call, create, take, item, manifest } = setup()
  const { lesson } = await create('stories', [])
  const text = 'One short line.'
  const { itemId, lines } = await call<{ itemId: string, lines: { id: string }[] }>('add_story', {
    lessonId: lesson.id, lines: [{ text, at: 1.25 }],
  })
  const lineId = lines[0]!.id
  const save = (phrase: string) => call<{ itemId: string }>('save_story_word', { itemId, lineId, phrase })
  const first = await save('One')
  const kept = await save('short')
  take(itemId, 'story')
  take(kept.itemId, 'word')
  await call('delete_from_library', { kind: 'item', id: first.itemId })
  assert.deepEqual(item(itemId).lines![0]!.marks.map(mark => mark.itemId), [undefined, kept.itemId])
  await call('delete_from_library', { kind: 'item', id: itemId })
  assert.deepEqual(item(kept.itemId).origin, { itemId, lineId, at: 1.25, context: text })
  assert.deepEqual(manifest.files.map(file => file.id), ['audio-word'])
  const found = await call<{ items: Item[] }>('search_library', { query: 'short line', level: 'stories', recorded: true })
  assert.deepEqual(found.items.map(row => row.id), [kept.itemId])
})

test('Search combines language, lesson, normalized text and status filters. Rewording retracts a speaker check', async () => {
  const { create, call, item, take } = setup()
  const { lesson, itemIds } = await create('words', ['First', 'Second'])
  const first = itemIds[0]!
  const second = itemIds[1]!
  const other = await create('words', ['PÃO'], 'Another')
  take(first, 'old')
  take(first, 'new', 5)
  const patch = (edits: object[]) => call('update_items', { edits })
  await patch([{ itemId: first, expression: 'pão', mainClipId: 'old', flagged: true }, { itemId: second, note: 'pão' }])
  await call('record_speaker_check', { itemId: first, exactText: 'pão', confirmedBySpeaker: true })
  item(first).missed = 2
  const scope = { languageId: lesson.languageId, query: 'PA\u0303O' }
  const find = (extra: object) => call<{ items: Item[], total: number, nextOffset: number | null }>('search_library', { ...scope, ...extra })
  const page = await find({ limit: 1 })
  assert.deepEqual((await find({ query: 'pao FIRST' })).items.map(row => row.id), [first])
  await call('update_lesson', { lessonId: lesson.id, title: 'Café da manhã' })
  const list = await call('list_lessons', { level: 'words', query: 'CAFE DA MANHA' })
  assert.partialDeepStrictEqual(list, { total: 1, lessons: [{ id: lesson.id, title: 'Café da manhã' }] })
  assert.equal(page.total, 2)
  assert.equal(page.nextOffset, 1)
  assert.equal((await find({ offset: page.nextOffset })).items[0]?.id, second)
  const match = await find({ flagged: true, checked: true, missed: true, recorded: true })
  assert.deepEqual(match.items.map(row => row.id), [first])
  assert.deepEqual((await find({ flagged: false, checked: false, recorded: false })).items.map(row => row.id), [second])
  await assert.rejects(find({ lessonId: other.lesson.id }), { code: 'not_found' })
  await assert.rejects(patch([{ itemId: first, cue: 'Changed' }, { itemId: second, mainClipId: 'old' }]), invalid)
  assert.equal(item(first).cue, 'First')
  await patch([{ itemId: first, note: 'context' }])
  assert.ok(item(first).checked)
  assert.equal((await call('get_item', { itemId: first })).preferredClipId, 'old')
  await patch([{ itemId: first, expression: 'altered', mainClipId: null }])
  assert.equal(item(first).checked, null)
  assert.equal((await call('get_item', { itemId: first })).preferredClipId, 'new')
})

test('Search distinguishes any miss from frequent misses and ignores Recall ratings for superseded wording', async () => {
  const { call, create, item } = setup()
  const { lesson, itemIds } = await create('words', ['Reviewed', 'Recovered', 'Difficult'])
  const [reviewed, recovered, difficult] = itemIds as [string, string, string]
  item(reviewed).expression = 'word'
  Object.assign(item(recovered), { missed: 1, right: 20 })
  Object.assign(item(difficult), { missed: 3, right: 1 })
  const { queue } = await call<{ queue: { prompt: object }[] }>('get_recall_queue', { languageId: lesson.languageId })
  await call('grade_recall', { prompt: queue[0]!.prompt, grade: 'again' })
  const ids = async (args: object) => (await call<{ items: Item[] }>('search_library', args)).items.map(row => row.id)
  assert.deepEqual(await ids({ missed: true }), [reviewed, recovered, difficult])
  assert.deepEqual(await ids({ oftenMissed: true }), [difficult])
  assert.deepEqual(await ids({ missed: true, oftenMissed: false }), [reviewed, recovered])
  await call('update_items', { edits: [{ itemId: reviewed, expression: 'corrected' }] })
  assert.deepEqual(await ids({ missed: false }), [reviewed])
})

test('Exports page over individual story lines, preserve all takes and exclude sample content and practice results', async () => {
  const { create, call, manifest, take, item } = setup()
  const { lesson } = await create('stories', [])
  const lines = [{ text: 'First', at: 0 }, { text: 'Second', at: 1 }, { text: 'Third' }]
  const { itemId } = await call<{ itemId: string }>('add_story', { lessonId: lesson.id, lines })
  take(itemId, 'a')
  take(itemId, 'b', 2)
  const lineId = item(itemId).lines![1]!.id
  await call('record_speaker_check', { itemId, lineId, exactText: 'Second', confirmedBySpeaker: true })
  const words = await create('words', ['Cue'])
  const word = item(words.itemIds[0]!)
  word.expression = 'Word'
  word.right = 12
  word.missed = 3
  manifest.rows.languages.push({ ...stamp, id: 'demo', name: 'Example', sample: true })
  const sample = { ...words.lesson, id: 'sample', languageId: 'demo', sample: true }
  manifest.rows.lessons.push(sample)
  addItem(manifest.rows, sample, { cue: 'Sample', expression: 'Example' })
  const matches = await call('search_library', { query: 'second', level: 'stories', checked: false })
  assert.partialDeepStrictEqual(matches, { items: [{ id: itemId, matchingLine: { id: lineId } }] })
  const first = await call('export_examples', { limit: 2 })
  assert.partialDeepStrictEqual(first, {
    total: 4, nextOffset: 2, examples: [
      { expression: 'First', at: 0, checkedAt: null },
      { expression: 'Second', at: 1, lineId, preferredClipId: 'b' },
    ],
    sources: [{ itemId, clips: [{ id: 'b' }, { id: 'a' }] }],
  })
  assert.equal((first.sources as object[]).length, 1)
  const second = await call<{ examples: object[], sources: object[], nextOffset: number | null }>('export_examples', { offset: first.nextOffset, limit: 2 })
  assert.equal(second.nextOffset, null)
  assert.partialDeepStrictEqual(second.examples, [{ expression: 'Third' }, { expression: 'Word' }])
  assert.partialDeepStrictEqual(second.sources, [{ itemId }, { itemId: word.id }])
  for (const key of ['right', 'missed', 'recall']) {
    assert.ok(!(key in second.examples[1]!))
    assert.ok(!(key in second.sources[1]!))
  }
  const checkedOnly = await call('export_examples', { checkedOnly: true, recordedOnly: true })
  assert.partialDeepStrictEqual(checkedOnly, { total: 1, examples: [{ itemId, lineId, checkedAt: item(itemId).lines![1]!.checkedAt }] })
  assert.equal((await call('export_examples', { includeSamples: true })).total, 5)
  assert.equal((await call('export_examples', { recordedOnly: true })).total, 3)
})

test('Audio-only stories survive export, while unfilled routine variants and empty, unrecorded tellings do not', async () => {
  const { call, create, take } = setup()
  const { lesson } = await create('stories', [])
  const add = (lines: { text: string }[]) => call<{ itemId: string }>('add_story', { lessonId: lesson.id, lines })
  const bare = await add([])
  const blank = await add([{ text: '' }])
  await add([])
  take(bare.itemId, 'recording')
  take(blank.itemId, 'untranscribed')
  const routine = await create('routines', ['Start', 'Finish'])
  const variant = await call<Variant>('add_routine_pass', { lessonId: routine.lesson.id, name: 'Another' })
  const recorded = variant.links[1]!.itemId
  take(recorded, 'alternate')
  const page = await call('export_examples')
  assert.partialDeepStrictEqual(page, {
    total: 3, examples: [
      { itemId: bare.itemId, expression: '', preferredClipId: 'recording', checkedAt: null },
      { itemId: blank.itemId, expression: '', preferredClipId: 'untranscribed', checkedAt: null },
      { itemId: recorded, expression: '', preferredClipId: 'alternate', checkedAt: null },
    ],
    sources: [{ itemId: bare.itemId }, { itemId: blank.itemId }, { itemId: recorded, cue: 'Finish', passId: variant.pass.id }],
  })
  assert.equal((await call('export_examples', { checkedOnly: true })).total, 0)
})

test('Lesson and language deletions collect only their files, even when other files share identical bytes', async () => {
  const { create, call, manifest, take, file } = setup()
  const first = await create('words', ['one'])
  const second = await create('words', ['two'])
  const other = await create('words', ['three'], 'Other')
  manifest.rows.lessons[0]!.photos = [file('scene', 'image/jpeg')]
  take(first.itemIds[0]!, 'one')
  take(second.itemIds[0]!, 'two')
  take(other.itemIds[0]!, 'three')
  await call('delete_from_library', { kind: 'lesson', id: first.lesson.id })
  assert.deepEqual(manifest.files.map(file => file.id), ['audio-three', 'audio-two'])
  await call('delete_from_library', { kind: 'language', id: second.lesson.languageId })
  assert.deepEqual(manifest.files.map(file => file.id), ['audio-three'])
  assert.deepEqual(manifest.rows.lessons, [other.lesson])
  assert.deepEqual(manifest.rows.languages.map(row => row.id), [other.lesson.languageId])
})
