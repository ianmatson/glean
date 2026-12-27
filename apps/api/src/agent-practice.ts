import { z } from 'zod'
import { buildRound } from '../../app/src/lib/quiz.ts'
import { candidate, gradeItem, intervals, latest, plan, retry, type Grade, type Prompt, type RecallSource } from '../../app/src/lib/recall.ts'
import { isChecked, type Clip, type Item } from '../../app/src/lib/types.ts'
import { id, ToolError, type Registry, type Rows } from './agent-tools.ts'

const scope = { languageId: id, lessonId: id.optional() }
const promptSchema = z.strictObject({
  itemId: id,
  direction: z.enum(['listen', 'say']),
  cardRevision: z.string().regex(/^[0-9a-f]{16}$/),
  previousAttemptId: id.nullable(),
})

// A snapshot has no live Svelte library. Resolve the same inherited cues,
// pictures and preferred takes in one pass, even for a large language.
export function source(rows: Rows): RecallSource {
  const items = new Map(rows.items.map(item => [item.id, item]))
  const takes = new Map<string, Clip>()
  for (const clip of rows.clips) {
    const preferred = items.get(clip.itemId)?.mainClipId
    const current = takes.get(clip.itemId)
    if (!current || clip.id === preferred || (current.id !== preferred && clip.createdAt > current.createdAt)) {
      takes.set(clip.itemId, clip)
    }
  }
  const step = (item: Item) => item.stepId ? items.get(item.stepId) : undefined
  return {
    item: id => items.get(id),
    mainClip: item => takes.get(item.id),
    cueOf: item => item.cue || step(item)?.cue || '',
    pictureOf: item => item.image ?? step(item)?.image ?? null,
  }
}

function pool(rows: Rows, { languageId, lessonId }: { languageId: string, lessonId?: string }) {
  if (!rows.languages.some(language => language.id === languageId)) throw new ToolError('not_found', 'Language not found.')
  const lessons = rows.lessons.filter(lesson => lesson.languageId === languageId && (!lessonId || lesson.id === lessonId))
  if (lessonId && !lessons.length) throw new ToolError('not_found', 'Lesson not found in this language.')
  const selected = new Set(lessons.map(lesson => lesson.id))
  const library = source(rows)
  const items = rows.items.filter(item => selected.has(item.lessonId) && item.kind !== 'telling'
    && (!item.stepId || item.expression || library.mainClip(item)))
  return { library, items }
}

function key(prompt: Prompt) {
  return {
    itemId: prompt.id, direction: prompt.direction,
    cardRevision: prompt.revision, previousAttemptId: prompt.previous ?? null,
  }
}

function audio(clip: Clip) {
  return { clipId: clip.id, audio: clip.media, seconds: clip.seconds }
}

function question(library: RecallSource, prompt: Prompt, includeAnswers: boolean, now: number) {
  const item = library.item(prompt.id)!
  const clip = library.mainClip(item)
  const meaning = { cue: library.cueOf(item), picture: library.pictureOf(item) }
  const expression = { expression: item.expression }
  const listen = prompt.direction === 'listen'
  return {
    prompt: key(prompt), lessonId: item.lessonId, fresh: prompt.fresh,
    front: listen ? (clip ? audio(clip) : expression) : meaning,
    ...(includeAnswers ? { answer: { ...expression, ...(listen ? meaning : clip && audio(clip)) } } : {}),
    intervalsMs: intervals(library, prompt, now),
  }
}

function gradeRecall(rows: Rows, card: z.infer<typeof promptSchema>, grade: Grade) {
  const now = Date.now()
  const library = source(rows)
  const item = library.item(card.itemId)
  const pick = item && candidate(library, item)
  const stale = () => new ToolError('stale_prompt', 'This prompt changed or was already graded. Get the recall queue again.')
  if (!pick || (pick.direction && pick.direction !== card.direction)) throw stale()
  const prompt: Prompt = {
    id: card.itemId, direction: card.direction, revision: card.cardRevision,
    previous: card.previousAttemptId ?? undefined, fresh: !pick.direction,
  }

  // Allow one early corrective try after a miss. A second miss waits for
  // the next scheduled turn, even if a client assembles its own prompt.
  const early = pick.due > now
  if (early) {
    const history = pick.item.recall?.filter(row => row.revision === pick.version)
    const last = history?.at(-1)
    const previous = history?.at(-2)
    if (last?.grade !== 'again'
      || (previous?.grade === 'again' && previous.direction === last.direction && last.at < previous.due)) throw stale()
  }
  const result = gradeItem(library, prompt, grade, crypto.randomUUID(), now)
  if (!result) throw stale()
  pick.item.recall = result.item.recall
  const second = !early && retry(library, prompt)
  return {
    attempt: result.attempt, nextAt: candidate(library, pick.item)!.due,
    ...(second ? { retry: key(second) } : {}),
  }
}

function progress(library: RecallSource, items: Item[], now: number) {
  const counts = { items: items.length, recorded: 0, written: 0, checked: 0, flagged: 0 }
  const quiz = { right: 0, missed: 0 }
  const recall = { fresh: 0, due: 0, scheduled: 0, within24Hours: 0, within7Days: 0, nextAt: null as number | null }
  const difficult = []
  for (const item of items) {
    if (library.mainClip(item)) counts.recorded++
    if (item.expression) counts.written++
    if (isChecked(item)) counts.checked++
    if (item.flagged) counts.flagged++
    quiz.right += item.right
    quiz.missed += item.missed
    const pick = candidate(library, item)
    if (pick) {
      if (!pick.direction) recall.fresh++
      else if (pick.due <= now) recall.due++
      else {
        recall.scheduled++
        if (pick.due <= now + 86_400_000) recall.within24Hours++
        if (pick.due <= now + 7 * 86_400_000) recall.within7Days++
        if (recall.nextAt === null || pick.due < recall.nextAt) recall.nextAt = pick.due
      }
    }
    const last = pick && latest(item, pick.version)
    if (item.missed > item.right || last?.grade === 'again' || last?.grade === 'hard') {
      difficult.push({
        itemId: item.id, lessonId: item.lessonId, right: item.right, missed: item.missed,
        lastGrade: last?.grade ?? null, lastAt: last?.at ?? null,
      })
    }
  }
  difficult.sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0) || b.missed - a.missed)
  return { asOf: now, counts, quiz, recall, difficultCount: difficult.length, difficult: difficult.slice(0, 20) }
}

export function practiceTools(registry: Registry): void {
  registry.read('get_recall_queue',
    'Deal up to ten due and new cards, one per routine step. Show front first. Use get_item after the learner tries, or includeAnswers to preload hidden answers. Pass prompt unchanged to grade_recall. nextAt is the next future review in Unix milliseconds.',
    z.strictObject({ ...scope, includeAnswers: z.boolean().optional(), limit: z.int().min(1).max(10).optional(), skipItemIds: z.array(id).max(100).optional() }),
    (rows, args) => {
      const { library, items } = pool(rows, args)
      const skipped = new Set(args.skipItemIds)
      const now = Date.now()
      const { due, fresh, next, queue } = plan(library, items.filter(item => !skipped.has(item.id)), now)
      return { due, fresh, nextAt: next, queue: queue.slice(0, args.limit).map(prompt => question(library, prompt, !!args.includeAnswers, now)) }
    })

  registry.write('grade_recall',
    'Record the learner’s own rating after revealing a Recall answer. Again means forgotten, hard means remembered with effort, good means immediate. Never infer a rating. Offer retry once after several other cards. nextAt includes the reverse direction. This never verifies a spelling.',
    z.strictObject({ prompt: promptSchema, grade: z.enum(['again', 'hard', 'good']) }),
    (rows, { prompt, grade }) => gradeRecall(rows, prompt, grade))

  registry.read('get_quiz_round',
    'Build a listening quiz using recorded items. Play the clip and show the choices. Keep targetId hidden and compare it with the learner’s first choice, then call record_quiz. Pictures fall back to text.',
    z.strictObject({
      ...scope, choices: z.int().min(2).max(6).optional(), limit: z.int().min(1).max(20).optional(),
      answers: z.enum(['pictures', 'words']).optional(),
    }),
    (rows, args) => {
      const { library, items } = pool(rows, args)
      const byId = new Map(items.map(item => [item.id, item]))
      const picture = (item: Item) => args.answers !== 'words' ? library.pictureOf(item) : null
      const text = (item: Item) => library.cueOf(item) || item.expression
      const round = buildRound({
        ask: items.filter(item => library.mainClip(item)), offer: items, size: args.choices, most: args.limit ?? 20,
        look: item => {
          const image = picture(item)
          return image ? (image.kind === 'blob' ? image.id : image.path) : text(item)
        },
      })
      return { questions: round.map(({ target, choices }) => ({
        targetId: target, ...audio(library.mainClip(byId.get(target)!)!),
        choices: choices.map(itemId => {
          const item = byId.get(itemId)!
          const image = picture(item)
          return image ? { itemId, picture: image } : { itemId, text: text(item) }
        }),
      })) }
    })

  registry.write('record_quiz',
    'Count the learner’s first try on one listening or pointing question. Send the target itemId and right=false for a miss or reveal. Do not count corrections. Quiz scores never change Recall intervals or speaker checks.',
    z.strictObject({ itemId: id, right: z.boolean() }),
    (rows, { itemId, right }) => {
      const item = rows.items.find(item => item.id === itemId && item.kind !== 'telling')
      if (!item) throw new ToolError('not_found', 'Quiz item not found.')
      item[right ? 'right' : 'missed']++
      item.updatedAt = Date.now()
      return { itemId, right: item.right, missed: item.missed }
    })

  registry.read('get_progress',
    'Summarize one language or lesson. See content coverage, quiz totals, due and new cards, future reviews within 24 hours and 7 days, and up to 20 items often missed or last rated hard or again. Times are Unix milliseconds.',
    z.strictObject(scope),
    (rows, args) => {
      const { library, items } = pool(rows, args)
      return { ...args, ...progress(library, items, Date.now()) }
    })
}
