import { z } from 'zod'
import { overlaps } from '../../app/src/lib/draft.ts'
import type { Lesson } from '../../app/src/lib/types.ts'
import { getDraft, listDrafts } from './drafts.ts'
import { languageFor } from './agent-library.ts'
import { addItems, id, stamp, text, ToolError, type Context, type Registry, type Rows } from './agent-tools.ts'

async function pending(ctx: Context, draftId: string) {
  const draft = await getDraft(ctx.env.ACCOUNTS, ctx.account, draftId)
  if (!draft) throw new ToolError('not_found', 'This draft was already saved, discarded or expired.')
  return draft
}

function existing(rows: Rows, languageId: string) {
  const lessons = new Set(rows.lessons.filter(l => l.languageId === languageId).map(l => l.id))
  return rows.items.filter(i => lessons.has(i.lessonId))
}

export function draftTools(registry: Registry) {
  registry.read('list_drafts', 'List pending proposals in the shared inbox. Drafts expire after seven days.',
    z.strictObject({}), async (_rows, _args, ctx) => ({ drafts: await listDrafts(ctx.env.ACCOUNTS, ctx.account) }))

  registry.read('get_draft', 'Read an inbox proposal. Provide languageId to compare cues and expressions with an existing language. Each possibleRepeats flag corresponds to one entry.',
    z.strictObject({ draftId: id, languageId: id.optional() }), async (rows, args, ctx) => {
      const draft = await pending(ctx, args.draftId)
      if (!args.languageId) return { draft }
      const language = languageFor(rows, args.languageId, undefined)
      return { draft, possibleRepeats: overlaps(draft.entries, existing(rows, language.id)) }
    })

  registry.write('save_draft', 'Save a reviewed proposal to the synced library and remove it from the inbox. Use its suggested language or set languageId or language. Optionally supply the final title and edited entries. Keeps repeats unless skipRepeats is true.',
    z.strictObject({ draftId: id, languageId: id.optional(), language: text(100).min(1).optional(),
      title: text(100).min(1).optional(), skipRepeats: z.boolean().optional(),
      entries: z.array(z.strictObject({
        cue: text(200).min(1), expression: text(300).optional(), note: text(1000).optional(),
      })).min(1).max(100).optional(),
    }), async (rows, args, ctx) => {
      const draft = await pending(ctx, args.draftId)
      const before = rows.languages.length
      const language = languageFor(rows, args.languageId, args.language ?? (args.languageId ? undefined : draft.language))
      // Stable IDs match the browser's IndexedDB save, even after an interrupted acknowledgement.
      const key = 'mcp-' + draft.id
      if (rows.languages.length > before) {
        if (rows.languages.some(l => l.id === key)) throw new ToolError('conflict', 'Choose the destination by languageId.')
        language.id = key
      }
      if (rows.lessons.some(l => l.id === draft.id) || rows.items.some(i => i.id.startsWith(key + '-'))) {
        throw new ToolError('already_saved', 'This lesson is already in the library. Refresh the inbox.')
      }
      const entries = (args.entries ?? draft.entries).map(e => ({ cue: e.cue, expression: e.expression ?? '', note: e.note ?? '' }))
      const repeats = args.skipRepeats && overlaps(entries, existing(rows, language.id))
      const kept = repeats ? entries.filter((_entry, index) => !repeats[index]) : entries
      if (!kept.length) throw new ToolError('empty', 'All entries appear to be repeats. The draft remains in the inbox.')
      const lesson: Lesson = {
        ...stamp(), id: draft.id, languageId: language.id, level: draft.level,
        title: args.title ?? draft.title, table: [], sample: false,
      }
      rows.lessons.push(lesson)
      const items = addItems(rows, lesson, kept)
      items.forEach((item, order) => { item.id = key + '-' + order })
      ctx.acceptDraftId = draft.id
      return { lesson, itemIds: items.map(i => i.id), skipped: entries.length - kept.length, url: ctx.origin + '/#/lesson/' + lesson.id }
    })
}
