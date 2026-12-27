import { z } from 'zod'
import type { Language, Lesson, MediaRef } from '../../app/src/lib/types.ts'
import { addItems, find, id, lessonById, stamp, text, ToolError, type Context, type Registry, type Rows } from './agent-tools.ts'
import { queryTools, level } from './agent-query.ts'

const name = text(300).min(1)
const fields = {
  cue: text(2000).optional().describe('A reminder, instruction, or step in a routine.'),
  expression: text(10000).optional().describe('Target wording if known. Leave blank for audio-only items.'),
  note: text(10000).optional(), flagged: z.boolean().optional(),
}
const entry = z.strictObject(fields)
const entries = z.array(entry).min(1).max(250)
const description = { title: name, about: text(10000).optional(), speaker: text(300).optional() }
const invalid = (message: string) => new ToolError('invalid_edit', message)
const unique = (values: string[]) => new Set(values).size === values.length
const languageById = (rows: Rows, key: string) => find(rows.languages, key, 'Language')
const sameName = (a: string, b: string) => a.trim().normalize('NFC').toLowerCase() === b.trim().normalize('NFC').toLowerCase()

export function languageFor(rows: Rows, key: string | undefined, label: string | undefined): Language {
  if (!!key === !!label) throw invalid('Supply either languageId or language.')
  if (key) {
    const language = languageById(rows, key)
    if (language.sample) throw invalid('Choose your own language. Removing the sample also removes all lessons in it.')
    return language
  }
  const matches = rows.languages.filter(l => !l.sample && sameName(l.name, label!))
  if (matches.length > 1) throw invalid('More than one language has this name. Use languageId.')
  if (matches[0]) return matches[0]
  const language = { ...stamp(), name: label!, sample: false }
  rows.languages.push(language)
  return language
}

function reorder(rows: Rows, lesson: Lesson, ids: string[]) {
  const primary = rows.items.filter(item => item.lessonId === lesson.id && !item.stepId)
  const positions = new Map(ids.map((key, i) => [key, i]))
  if (positions.size !== ids.length || primary.length !== ids.length || primary.some(item => !positions.has(item.id))) {
    throw invalid('Provide every primary item in order, exactly once. Omit alternate passes.')
  }
  for (const item of rows.items) {
    if (item.lessonId !== lesson.id) continue
    const order = positions.get(item.stepId ?? item.id)!
    if (order !== item.order) Object.assign(item, { order, updatedAt: Date.now() })
  }
}

// Keep the same graph invariants as browser sync. A word taken from a story
// keeps its original excerpt even when its source telling has been removed.
const deletion = z.strictObject({
  kind: z.enum(['language', 'lesson', 'item', 'pass']), id,
  lessonId: id.optional().describe('Required for a routine pass only.'),
})
function remove(rows: Rows, args: z.infer<typeof deletion>, { manifest }: Context) {
  const { kind, id: key, lessonId } = args
  if ((kind === 'pass') !== !!lessonId) throw invalid('Only a routine pass needs its lessonId.')
  const lessons = new Set<string>()
  const items = new Set<string>()
  if (kind === 'language') {
    languageById(rows, key)
    rows.languages = rows.languages.filter(l => l.id !== key)
    for (const lesson of rows.lessons) if (lesson.languageId === key) lessons.add(lesson.id)
  } else if (kind === 'lesson') {
    const lesson = lessonById(rows, key)
    lessons.add(lesson.id)
    if (lesson.sample && !rows.lessons.some(other => other.id !== key && other.languageId === lesson.languageId)) {
      rows.languages = rows.languages.filter(l => !l.sample || l.id !== lesson.languageId)
    }
  } else if (kind === 'pass') {
    const lesson = lessonById(rows, lessonId!)
    find(lesson.passes ?? [], key, 'Pass')
    lesson.passes = lesson.passes!.filter(p => p.id !== key)
    lesson.updatedAt = Date.now()
  } else items.add(find(rows.items, key, 'Item').id)
  for (const item of rows.items) {
    if (lessons.has(item.lessonId) || (kind === 'pass' && item.lessonId === lessonId && item.passId === key)
      || (kind === 'item' && item.stepId === key)) items.add(item.id)
  }

  const removedFiles = new Set<string>()
  const forget = (ref: MediaRef | null) => { if (ref?.kind === 'blob') removedFiles.add(ref.id) }
  for (const lesson of rows.lessons) {
    if (lessons.has(lesson.id)) lesson.photos?.forEach(forget)
    if (lesson.table.some(k => items.has(k))) {
      lesson.table = lesson.table.filter(k => !items.has(k))
      lesson.updatedAt = Date.now()
    }
  }
  for (const item of rows.items) {
    if (items.has(item.id)) forget(item.image)
    for (const line of item.lines ?? []) for (const mark of line.marks) {
      if (mark.itemId && items.has(mark.itemId)) {
        delete mark.itemId
        item.updatedAt = Date.now()
      }
    }
  }
  const clips = rows.clips.filter(c => items.has(c.itemId))
  clips.forEach(c => forget(c.media))
  rows.lessons = rows.lessons.filter(l => !lessons.has(l.id))
  rows.items = rows.items.filter(i => !items.has(i.id))
  rows.clips = rows.clips.filter(c => !items.has(c.itemId))
  manifest.files = manifest.files.filter(file => !removedFiles.has(file.id))
  return { removed: { kind, id: key, lessons: lessons.size, items: items.size, clips: clips.length, files: removedFiles.size } }
}

export function libraryTools(registry: Registry) {
  queryTools(registry)
  registry.write('create_language', 'Create a language by its local name, or return the unique existing non-sample match.',
    z.strictObject({ name }), (rows, args) => ({ language: languageFor(rows, undefined, args.name) }))

  registry.write('rename_language', 'Change a language name without changing its ID or lessons.',
    z.strictObject({ languageId: id, name }), (rows, args) => {
      const language = languageById(rows, args.languageId)
      if (rows.languages.some(l => l.id !== language.id && !l.sample && sameName(l.name, args.name))) {
        throw invalid('Another language already has this name.')
      }
      Object.assign(language, { name: args.name, updatedAt: Date.now() })
      return { language }
    }, true)

  registry.write('create_lesson', 'Save a lesson directly. Use languageId or supply language to find or create one. Add up to 250 words or routine steps in order. For stories, follow with add_story.',
    z.strictObject({ languageId: id.optional(), language: name.optional(), level, ...description, entries: entries.optional() }),
    (rows, args, { origin }) => {
      if (args.entries && args.level === 'stories') throw invalid('Create the story lesson first, then use add_story.')
      const language = languageFor(rows, args.languageId, args.language)
      const lesson: Lesson = {
        ...stamp(), languageId: language.id, title: args.title, level: args.level, sample: false, table: [],
        ...(args.about && { about: args.about }), ...(args.speaker && { speaker: args.speaker }),
      }
      rows.lessons.push(lesson)
      const items = addItems(rows, lesson, args.entries ?? [])
      return { lesson, itemIds: items.map(i => i.id), url: origin + '/#/lesson/' + lesson.id }
    })

  registry.write('update_lesson', 'Edit a lesson or move it to another language. Set table to the ordered IDs in the current activity. Set order to reorder all primary items.',
    z.strictObject({ lessonId: id, ...description, title: name.optional(), languageId: id.optional(),
      table: z.array(id).max(2500).optional(), order: z.array(id).max(2500).optional() }),
    (rows, { lessonId, order, table, languageId, ...patch }) => {
      const lesson = lessonById(rows, lessonId)
      if (languageId && lesson.languageId !== languageId) {
        if (lesson.sample) throw invalid('Sample lessons cannot be moved into another language.')
        lesson.languageId = languageFor(rows, languageId, undefined).id
      }
      if (order) reorder(rows, lesson, order)
      if (table) {
        const keys = new Set(rows.items.filter(i => i.lessonId === lesson.id).map(i => i.id))
        if (!unique(table) || table.some(k => !keys.has(k))) throw invalid('Table IDs must be unique and belong to this lesson.')
        lesson.table = table
      }
      Object.assign(lesson, patch, { updatedAt: Date.now() })
      return { lesson }
    }, true)

  registry.write('add_items', 'Append up to 250 words or steps in one operation. Returns item IDs in input order for attaching photos or recordings.',
    z.strictObject({ lessonId: id, entries }), (rows, args) => {
      const lesson = lessonById(rows, args.lessonId)
      if (lesson.level === 'stories') throw invalid('Use add_story or save_story_word in a story lesson.')
      const items = addItems(rows, lesson, args.entries)
      return { itemIds: items.map(i => i.id) }
    })

  registry.write('update_items', 'Edit spellings, cues, notes, bookmarks or preferred takes in one batch. Changed wording clears its speaker check. Use edit_transcript on story lines.',
    z.strictObject({ edits: z.array(z.strictObject({ itemId: id, ...fields, mainClipId: id.nullable().optional() })).min(1).max(250) }),
    (rows, { edits }) => {
      const itemIds = edits.map(e => e.itemId)
      if (!unique(itemIds)) throw invalid('Combine changes to each item into one edit.')
      const items = new Map(rows.items.map(item => [item.id, item]))
      const owners = new Map(rows.clips.map(clip => [clip.id, clip.itemId]))
      for (const { itemId, ...patch } of edits) {
        const item = items.get(itemId)
        if (!item) throw new ToolError('not_found', 'An item was not found. Refresh the lesson.')
        if (patch.mainClipId && owners.get(patch.mainClipId) !== item.id) throw invalid('Choose a recording on this item.')
        if (patch.expression !== undefined && patch.expression !== item.expression) {
          if (item.kind === 'telling') throw invalid('Use edit_transcript to edit a telling.')
          if (item.checked) item.checked = null
        }
        Object.assign(item, patch, { updatedAt: Date.now() })
      }
      return { itemIds }
    }, true)

  registry.write('add_routine_pass', 'Add a different way to tell a routine. Creates one alternate item per primary step. Optionally give the expressions in step order.',
    z.strictObject({ lessonId: id, name, entries: entries.optional() }), (rows, args) => {
      const lesson = lessonById(rows, args.lessonId)
      if (lesson.level !== 'routines') throw invalid('Choose a routine lesson.')
      const steps = rows.items.filter(i => i.lessonId === lesson.id && !i.stepId && !i.origin && !i.kind)
        .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      if (!steps.length || (args.entries && args.entries.length !== steps.length)) throw invalid('Include one entry for each step in the routine.')
      if ((lesson.passes?.length ?? 0) >= 200) throw invalid('This routine already has 200 passes.')
      const pass = { id: crypto.randomUUID(), name: args.name }
      lesson.passes = [...(lesson.passes ?? []), pass]
      const items = addItems(rows, lesson, args.entries ?? steps.map(() => ({})))
      const links = items.map((item, i) => {
        const step = steps[i]!
        const key = step.id + '-' + pass.id
        Object.assign(item, { id: key.length <= 200 ? key : item.id, order: step.order, stepId: step.id, passId: pass.id })
        return { stepId: step.id, itemId: item.id }
      })
      return { pass, links }
    })

  registry.write('delete_from_library', 'Delete a language, lesson, item or routine pass and its dependent items, takes and photos. Deleting a source telling preserves words saved from it. Use remove_media for one file.',
    deletion, remove, true)
}
