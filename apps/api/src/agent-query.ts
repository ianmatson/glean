import { z } from 'zod'
import { candidate, latest } from '../../app/src/lib/recall.ts'
import { fold as folded, matcher } from '../../app/src/lib/search.ts'
import { source } from './agent-practice.ts'
import { isChecked, type Clip, type Item, type Lesson } from '../../app/src/lib/types.ts'
import { find, id, itemById, lessonById, page, paging, text, ToolError, type Registry, type Rows } from './agent-tools.ts'

export const level = z.enum(['words', 'routines', 'stories'])
const scope = { languageId: id.optional(), lessonId: id.optional() }
const itemOrder = (a: Item, b: Item) => a.order - b.order || a.createdAt - b.createdAt || a.id.localeCompare(b.id)
const byLesson = (rows: Rows, lesson: Lesson) => rows.items.filter(item => item.lessonId === lesson.id).sort(itemOrder)

function within(rows: Rows, args: { languageId?: string, lessonId?: string }) {
  if (args.languageId) find(rows.languages, args.languageId, 'Language')
  const lessons = new Map(rows.lessons.filter(l => (!args.languageId || l.languageId === args.languageId)
    && (!args.lessonId || l.id === args.lessonId)).map(l => [l.id, l]))
  if (args.lessonId && !lessons.size) throw new ToolError('not_found', 'Lesson not found in this selection.')
  return lessons
}

function index(rows: Rows) {
  const items = new Map(rows.items.map(item => [item.id, item]))
  const recordings = new Map<string, Clip[]>()
  for (const clip of rows.clips) {
    const group = recordings.get(clip.itemId) ?? []
    group.push(clip)
    recordings.set(clip.itemId, group)
  }
  for (const group of recordings.values()) group.sort((a, b) => b.createdAt - a.createdAt)
  function details(item: Item) {
    const step = item.stepId && items.get(item.stepId)
    const clips = recordings.get(item.id) ?? []
    return {
      effectiveCue: item.cue || (step && step.cue) || '',
      effectiveImage: item.image ?? (step ? step.image : null),
      preferredClipId: item.mainClipId ?? clips[0]?.id ?? null,
      clips,
    }
  }
  function card(item: Item) {
    const { lines, recall, ...data } = item
    const { clips, ...display } = details(item)
    return { ...data, ...display, lineCount: lines?.length ?? 0, clipCount: clips.length }
  }
  return { details, card, recordings }
}

function summary(rows: Rows) {
  const counts = new Map<string, number>()
  for (const item of rows.items) counts.set(item.lessonId, (counts.get(item.lessonId) ?? 0) + 1)
  return (lesson: Lesson) => ({
    id: lesson.id, title: lesson.title, languageId: lesson.languageId, level: lesson.level, sample: lesson.sample,
    about: lesson.about, speaker: lesson.speaker, updatedAt: lesson.updatedAt, createdAt: lesson.createdAt,
    photo: lesson.photos?.[0] ?? null, itemCount: counts.get(lesson.id) ?? 0,
  })
}

export function queryTools(registry: Registry) {
  registry.read('get_library', 'Start here. Browse synced languages, counts and the current revision. Sample languages are marked. Use list_lessons next.',
    z.strictObject(paging), (rows, args, { manifest }) => {
      const { results, ...rest } = page(rows.languages, args)
      const counts = new Map<string, number>()
      for (const lesson of rows.lessons) counts.set(lesson.languageId, (counts.get(lesson.languageId) ?? 0) + 1)
      return {
        ...rest, languages: results.map(lang => ({ ...lang, lessonCount: counts.get(lang.id) ?? 0 })),
        counts: { languages: rows.languages.length, lessons: rows.lessons.length, items: rows.items.length,
          clips: rows.clips.length, mediaBytes: manifest.files.reduce((n, file) => n + file.size, 0) },
      }
    })

  registry.read('list_lessons', 'Browse lessons by language, stage or title. Most recently edited first.',
    z.strictObject({ ...paging, languageId: id.optional(), level: level.optional(), query: text(300).optional() }), (rows, args) => {
      const q = folded(args.query ?? '')
      const lessons = [...within(rows, args).values()].filter(l => (!args.level || l.level === args.level)
        && (!q || folded(l.title).includes(q))).sort((a, b) => b.updatedAt - a.updatedAt)
      const { results, ...rest } = page(lessons, args)
      return { ...rest, lessons: results.map(summary(rows)) }
    })

  registry.read('get_lesson', 'Read a lesson, its table, photos, routine passes and ordered items. Use get_item for all takes and get_transcript for lines.',
    z.strictObject({ lessonId: id, ...paging }), (rows, args, { origin }) => {
      const lesson = lessonById(rows, args.lessonId)
      const { results, ...rest } = page(byLesson(rows, lesson), args)
      return { ...rest, lesson, url: origin + '/#/lesson/' + lesson.id, items: results.map(index(rows).card) }
    })

  registry.read('get_item', 'Reveal an item, including practice history, original context, effective cue and image, preferred take and all recording IDs.',
    z.strictObject({ itemId: id }), (rows, args) => {
      const item = itemById(rows, args.itemId)
      const { lines, ...detail } = item
      return { item: detail, lineCount: lines?.length ?? 0, ...index(rows).details(item) }
    })

  registry.read('search_library', 'Find examples by spelling, cue, note or transcript text. Combine filters to plan a session or find missed, flagged or unrecorded items.',
    z.strictObject({ ...paging, ...scope, query: text(1000).optional(), level: level.optional(), flagged: z.boolean().optional(),
      recorded: z.boolean().optional(), checked: z.boolean().optional(), missed: z.boolean().optional().describe('Any past quiz miss or most recent current Recall rating of again.'),
      oftenMissed: z.boolean().optional().describe('More quiz misses than correct answers.') }), (rows, args) => {
      const lessons = within(rows, args)
      const { details, card } = index(rows)
      const q = folded(args.query ?? '')
      const matchesQuery = matcher(args.query ?? '')
      const library = args.missed === undefined ? undefined : source(rows)
      const matches = []
      for (const item of rows.items) {
        const lesson = lessons.get(item.lessonId)
        if (!lesson || (args.level && lesson.level !== args.level)
          || (args.flagged !== undefined && item.flagged !== args.flagged)
          || (args.oftenMissed !== undefined && (item.missed > item.right) !== args.oftenMissed)) continue
        if (library) {
          const pick = candidate(library, item)
          if ((item.missed > 0 || (!!pick && latest(item, pick.version)?.grade === 'again')) !== args.missed) continue
        }
        const { effectiveCue, preferredClipId } = details(item)
        if (args.recorded !== undefined && !!preferredClipId !== args.recorded) continue
        const checked = item.kind === 'telling'
          ? !!item.lines?.length && item.lines.every(line => line.checkedAt !== null) : isChecked(item)
        if (args.checked !== undefined && args.checked !== checked) continue
        if (q && !matchesQuery(item, effectiveCue, item.origin?.context ?? '')) continue
        const line = q ? item.lines?.find(l => folded(l.text).includes(q)) : undefined
        matches.push({ item, line, lesson })
      }
      const { results, ...rest } = page(matches, args)
      return { ...rest, items: results.map(({ item, line, lesson }) => ({
        ...card(item), languageId: lesson.languageId, lessonTitle: lesson.title, matchingLine: line,
      })) }
    })

  registry.read('export_examples', 'Page through reusable language evidence. Includes all takes, source references and exact speaker checks. Cues are prompts. Story times are seconds into the preferred recording. Learner grades are excluded.',
    z.strictObject({ ...scope, ...paging, checkedOnly: z.boolean().optional(), recordedOnly: z.boolean().optional(),
      includeSamples: z.boolean().optional() }), (rows, args) => {
      const lessons = within(rows, args)
      const { details } = index(rows)
      const examples = []
      // A long telling may occupy this entire page. Send the takes only once.
      const sources = new Map<string, object>()
      let total = 0
      for (const item of rows.items) {
        const lesson = lessons.get(item.lessonId)
        if (!lesson || (lesson.sample && !args.includeSamples)) continue
        const { effectiveCue, effectiveImage, preferredClipId, clips } = details(item)
        if (args.recordedOnly && !clips.length) continue
        const telling = item.kind === 'telling'
        const lines = telling ? item.lines?.filter(line => line.text.trim()) : undefined
        if (!clips.length && !(telling ? lines?.length : item.expression.trim())) continue
        for (const line of lines?.length ? lines : [null]) {
          const checkedAt = line ? line.checkedAt : !telling && isChecked(item) ? item.checked!.at : null
          if (args.checkedOnly && checkedAt === null) continue
          if (total++ < (args.offset ?? 0) || examples.length >= (args.limit ?? 30)) continue
          if (!sources.has(item.id)) sources.set(item.id, {
            itemId: item.id, cue: effectiveCue, image: effectiveImage, note: item.note, clips,
            stepId: item.stepId, passId: item.passId, origin: item.origin,
          })
          examples.push({
            languageId: lesson.languageId, lessonId: lesson.id, level: lesson.level, itemId: item.id, sample: lesson.sample,
            expression: line ? line.text : telling ? '' : item.expression, checkedAt, preferredClipId,
            ...(line && { lineId: line.id, at: line.at, marks: line.marks }),
          })
        }
      }
      const next = (args.offset ?? 0) + examples.length
      return { examples, sources: [...sources.values()], total, nextOffset: next < total ? next : null }
    })
}
