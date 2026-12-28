import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkRows } from '../../app/src/lib/library-format.ts'
import type { Clip, Item } from '../../app/src/lib/types.ts'
import { practiceTools } from '../src/agent-practice.ts'
import type { Rows } from '../src/agent-tools.ts'
import { fixture } from './agent-fixture.ts'

const at = Date.UTC(2026, 9, 4, 12)
const hour = 3_600_000
const base = { createdAt: 1, updatedAt: 2 }
const scope = { languageId: 'language' }
const lesson = { id: 'lesson', ...scope, level: 'words' as const, title: 'Words', sample: false, table: [], ...base }
const item = (id: string, other: Partial<Item> = {}): Item => ({
  id, lessonId: lesson.id, cue: id, expression: 'word-' + id, note: '', flagged: false, mainClipId: null,
  image: null, right: 0, missed: 0, order: 0, ...base, ...other,
})
const clip = (itemId: string, id: string): Clip => ({
  id, itemId, media: { kind: 'blob', id: 'sound-' + id }, source: 'recorded', seconds: 1, ...base,
})

function setup(...items: Item[]) {
  const rows: Rows = {
    languages: ['language', 'other'].map(id => ({ id, name: id, sample: false, ...base })),
    lessons: [lesson, { ...lesson, id: 'second' }, { ...lesson, id: 'outside', languageId: 'other' }],
    items, clips: [],
  }
  const call = fixture(rows, practiceTools)
  const queue = async (options = {}) => (await call('get_recall_queue', { ...scope, ...options })).queue as Array<{
    prompt: { itemId: string, direction: string, previousAttemptId: string | null }, fresh: boolean,
    front: object, answer?: object, intervalsMs: Record<'again' | 'hard' | 'good', number>,
  }>
  return { rows, call, queue }
}

test('Recall deals scoped pairs, including a recording without spelling and a picture inherited from a routine', async () => {
  const image = { kind: 'blob', id: 'image' } as const
  const { rows, call, queue } = setup(
    item('step', { image, expression: '' }),
    item('alt', { stepId: 'step', passId: 'pass', cue: '', expression: '', mainClipId: 'chosen', flagged: true }),
    item('also', { stepId: 'step', passId: 'pass2', cue: '' }),
    item('telling', { kind: 'telling' }), item('missing', { cue: '' }),
    item('kept', { lessonId: 'second' }), item('elsewhere', { lessonId: 'outside' }),
  )
  rows.clips = [clip('alt', 'chosen'), { ...clip('alt', 'latest'), createdAt: 3 }]
  const before = structuredClone(rows)
  const [first, second] = await queue()
  assert.deepEqual(await queue({ limit: 1 }), [first])
  assert.equal(first?.prompt.itemId, 'alt')
  assert.equal(first?.prompt.previousAttemptId, null)
  assert.deepEqual(first?.front, { clipId: 'chosen', audio: rows.clips[0]?.media, seconds: 1 })
  assert.ok(first && !('answer' in first))
  assert.deepEqual(second?.front, { cue: 'kept', picture: null })
  assert.equal(second?.prompt.direction, 'say')
  const shown = await queue({ lessonId: lesson.id, includeAnswers: true })
  assert.equal(shown.length, 1)
  assert.deepEqual(shown[0]?.answer, { expression: '', cue: 'step', picture: image })
  assert.equal((await queue({ skipItemIds: ['alt'] }))[0]?.prompt.itemId, 'also')
  await assert.rejects(call('get_recall_queue', { ...scope, lessonId: 'outside' }), { code: 'not_found' })
  await assert.rejects(call('get_progress', { languageId: 'unknown' }), { code: 'not_found' })
  assert.deepEqual(rows, before)
  rows.items[0]!.cue = 'changed'
  await assert.rejects(call('grade_recall', { prompt: first.prompt, grade: 'good' }), { code: 'stale_prompt' })
  assert.equal(rows.items[1]?.recall, undefined)
})

test('Each rating updates the correct FSRS direction once, keeps checked evidence and leaves quiz totals alone', async t => {
  let now = at
  t.mock.method(Date, 'now', () => now)
  const word = item('one', { checked: { text: 'word-one', at: 1 }, missed: 1 })
  const { rows, queue, call } = setup(word)
  const original = structuredClone(word)
  const [first] = await queue()
  assert.ok(first)
  await assert.rejects(call('grade_recall', { prompt: first.prompt, grade: 'easy' }))
  await assert.rejects(call('grade_recall', { prompt: first.prompt, grade: 'good', checked: true }))
  const graded = await call('grade_recall', { prompt: first.prompt, grade: 'good' })
  assert.deepEqual(graded.attempt, word.recall?.[0])
  // The preview is for this direction. The other direction comes due earlier.
  const due = at + first.intervalsMs.good
  assert.equal(word.recall?.[0]?.due, due)
  assert.ok(typeof graded.nextAt === 'number' && graded.nextAt > at && graded.nextAt < due)
  assert.deepEqual(await queue(), [])
  await assert.rejects(call('grade_recall', { prompt: first.prompt, grade: 'again' }), { code: 'stale_prompt' })
  const progress = await call('get_progress', scope)
  assert.deepEqual(progress.counts, { items: 1, recorded: 0, written: 1, checked: 1, flagged: 0 })
  assert.deepEqual(progress.recall, { fresh: 0, due: 0, scheduled: 1, within24Hours: 1, within7Days: 1, nextAt: graded.nextAt })
  now = graded.nextAt
  const [second] = await queue()
  assert.ok(second)
  assert.equal(second.prompt.direction, 'say')
  assert.equal(second.prompt.previousAttemptId, word.recall?.[0]?.id)
  assert.equal(second.fresh, false)
  await call('grade_recall', { prompt: second.prompt, grade: 'hard' })
  const { recall, ...rest } = word
  assert.deepEqual(rest, original)
  assert.deepEqual(recall?.map(row => row.direction), ['listen', 'say'])
  assert.equal(recall?.[1]?.due, now + second.intervalsMs.hard)
  assert.deepEqual(checkRows(rows, new Map()).items, rows.items)
})

test('A missed card can be retried once before it is due, with a short interval after a correction', async t => {
  let now = at
  t.mock.method(Date, 'now', () => now)
  for (const grade of ['again', 'good']) {
    const word = item('one')
    const { call, queue } = setup(word)
    const { prompt, intervalsMs } = (await queue())[0]!
    const missed = await call('grade_recall', { prompt, grade: 'again' })
    assert.equal(missed.nextAt, now + intervalsMs.again)
    assert.deepEqual(await queue(), [])
    now += 60_000
    const second = await call('grade_recall', { prompt: missed.retry, grade })
    assert.ok(!('retry' in second))
    assert.ok(word.recall![1]!.due <= now + 24 * hour)
    const third = { ...prompt, previousAttemptId: word.recall![1]!.id }
    await assert.rejects(call('grade_recall', { prompt: third, grade: 'good' }), { code: 'stale_prompt' })
    assert.equal(word.recall?.length, 2)
    now = Number(second.nextAt)
    assert.equal((await queue())[0]?.prompt.itemId, word.id)
  }
})

test('Listening quizzes use distinct choices and first-try scores without counting them as Recall or evidence', async () => {
  const word = item('sound')
  const { rows, call } = setup(
    word, item('twin', { cue: word.cue }), item('different'),
    item('other', { lessonId: 'outside' }), item('story', { kind: 'telling' }),
  )
  rows.clips = [clip(word.id, 'older'), { ...clip(word.id, 'newer'), createdAt: 2 }]
  const { questions } = await call('get_quiz_round', scope) as { questions: Array<{ targetId: string, clipId: string, choices: {itemId: string}[] }> }
  assert.equal(questions.length, 1)
  assert.equal(questions[0]?.targetId, 'sound')
  assert.equal(questions[0]?.clipId, 'newer')
  assert.deepEqual(questions[0]?.choices.map(q => q.itemId).sort(), ['different', 'sound'])
  assert.deepEqual(await call('record_quiz', { itemId: word.id, right: false }), { itemId: word.id, right: 0, missed: 1 })
  assert.equal(word.checked, undefined)
  assert.equal(word.recall, undefined)
  assert.ok(word.updatedAt > base.updatedAt)
  await assert.rejects(call('record_quiz', { itemId: 'story', right: true }), { code: 'not_found' })
  const progress = await call('get_progress', { ...scope, lessonId: lesson.id })
  assert.deepEqual(progress.quiz, { right: 0, missed: 1 })
  assert.deepEqual(progress.counts, { items: 3, recorded: 1, written: 3, checked: 0, flagged: 0 })
  assert.deepEqual(progress.difficult, [{ itemId: word.id, lessonId: lesson.id, right: 0, missed: 1, lastGrade: null, lastAt: null }])
  await call('record_quiz', { itemId: word.id, right: true })
  assert.deepEqual((await call('get_progress', scope)).difficult, [])
})
