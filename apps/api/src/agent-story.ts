import { z } from 'zod'
import { addMark, editLine, joinLine, newLine, splitLine } from '../../app/src/lib/transcript.ts'
import type { Line } from '../../app/src/lib/types.ts'
import {
  addItem, id, itemById, lessonById, page, paging, text, ToolError, type Registry, type Rows,
} from './agent-tools.ts'

const at = z.number().nonnegative().nullable().optional().describe('Start in seconds. Use null for unknown.')
const offset = z.int().nonnegative()
const lineInput = { text: text(100_000), at }
const edit = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('insert'), ...lineInput, beforeLineId: id.optional() }),
  z.strictObject({ op: z.literal('edit'), lineId: id, text: lineInput.text.optional(), at }),
  z.strictObject({ op: z.literal('delete'), lineId: id }),
  z.strictObject({ op: z.literal('remove_mark'), lineId: id, markId: id }),
  z.strictObject({ op: z.literal('split'), lineId: id, offset, at }),
  z.strictObject({ op: z.literal('join'), lineId: id }),
])

function story(rows: Rows, itemId: string) {
  const item = itemById(rows, itemId)
  if (item.kind !== 'telling') throw new ToolError('invalid_item', 'Use the itemId of a story telling.')
  return item
}

function indexOfLine(lines: Line[], lineId: string) {
  const index = lines.findIndex(line => line.id === lineId)
  if (index < 0) throw new ToolError('not_found', 'Line not found in this telling.')
  return index
}

function boundary(value: string, position: number) {
  if (position > value.length || !value.slice(0, position).isWellFormed()) {
    throw new ToolError('invalid_offset', 'Use a UTF-16 offset at a character boundary in this line.')
  }
}

// Keep the IDs of untouched lines and the original context of words already
// saved from this telling. The editor uses the same mark and check rules.
function applyEdits(original: Line[], edits: z.infer<typeof edit>[]) {
  let lines = original.slice()
  const changed = new Set<string>()
  const removed: string[] = []
  for (const entry of edits) {
    if (entry.op === 'insert') {
      const line = newLine(entry.text, entry.at)
      lines.splice(entry.beforeLineId ? indexOfLine(lines, entry.beforeLineId) : lines.length, 0, line)
      changed.add(line.id)
      continue
    }
    const index = indexOfLine(lines, entry.lineId)
    const line = lines[index]!
    switch (entry.op) {
      case 'edit':
        if (entry.text === undefined && entry.at === undefined) throw new ToolError('invalid_edit', 'Supply text or a start time.')
        lines[index] = { ...editLine(line, entry.text ?? line.text), at: entry.at === undefined ? line.at : entry.at }
        break
      case 'delete':
        lines.splice(index, 1)
        removed.push(line.id)
        continue
      case 'remove_mark': {
        const marks = line.marks.filter(mark => mark.id !== entry.markId)
        if (marks.length === line.marks.length) throw new ToolError('not_found', 'Mark not found on this line.')
        lines[index] = { ...line, marks }
        break
      }
      case 'split':
        boundary(line.text, entry.offset)
        lines = splitLine(lines, index, entry.offset, entry.at ?? null)
        changed.add(lines[index + 1]!.id)
        break
      case 'join':
        if (!index) throw new ToolError('invalid_edit', 'The first line has no preceding line to join.')
        lines = joinLine(lines, index).lines
        changed.add(lines[index - 1]!.id)
        removed.push(line.id)
        continue
    }
    changed.add(line.id)
  }
  return { lines, updated: lines.filter(line => changed.has(line.id)), removed }
}

const selection = {
  phrase: text(100_000).min(1).optional(), markId: id.optional(), from: offset.optional(), to: offset.optional(),
}

function select(line: Line, args: { phrase?: string, markId?: string, from?: number, to?: number }) {
  let { from, to } = args
  const { phrase, markId } = args
  if (Number(!!markId) + Number(!!phrase) + Number(from !== undefined || to !== undefined) !== 1) {
    throw new ToolError('invalid_selection', 'Choose one phrase, one markId, or a from/to range.')
  }
  if (markId) {
    const mark = line.marks.find(mark => mark.id === markId)
    if (!mark) throw new ToolError('not_found', 'Mark not found on this line.')
    return { line, mark }
  }
  if (phrase) {
    from = line.text.indexOf(phrase)
    if (from < 0) throw new ToolError('not_found', 'Phrase not found in this line.')
    if (line.text.indexOf(phrase, from + 1) >= 0) throw new ToolError('ambiguous_phrase', 'This phrase occurs more than once. Use from and to.')
    to = from + phrase.length
  }
  if (from === undefined || to === undefined || from >= to) throw new ToolError('invalid_selection', 'Supply a non-empty from/to range.')
  boundary(line.text, from)
  boundary(line.text, to)
  const result = addMark(line, from, to)
  if (!result) throw new ToolError('invalid_selection', 'Select a word or phrase that does not overlap another saved word.')
  return result
}

export function storyTools(registry: Registry): void {
  registry.write('add_story',
    'Create one telling in a Stories lesson. Supply any transcript lines in order with optional start times. Attach a recording separately with attach_media using the returned itemId.',
    z.strictObject({ lessonId: id, cue: text(1000).optional(), lines: z.array(z.strictObject(lineInput)).max(500).optional() }),
    (rows, args) => {
      const lesson = lessonById(rows, args.lessonId)
      if (lesson.level !== 'stories') throw new ToolError('invalid_lesson', 'Choose a Stories lesson.')
      const count = rows.items.filter(item => item.lessonId === lesson.id && item.kind === 'telling').length
      const cue = args.cue || (count ? 'Recording ' + (count + 1) : 'First telling')
      const item = addItem(rows, lesson, { cue })
      item.kind = 'telling'
      item.lines = (args.lines ?? []).map(line => newLine(line.text, line.at))
      return { itemId: item.id, lessonId: lesson.id, cue, lines: item.lines }
    })

  registry.read('get_transcript',
    'Read one telling in order. Each line has its ID, text, start time in seconds, speaker check and marked phrases. Marks use zero-based UTF-16 offsets, with the end excluded.',
    z.strictObject({ itemId: id, ...paging }),
    (rows, args) => {
      const item = story(rows, args.itemId)
      return { itemId: item.id, lessonId: item.lessonId, cue: item.cue, ...page(item.lines ?? [], args) }
    })

  registry.write('edit_transcript',
    'Edit lines in order. Insert appends unless beforeLineId is set. Split uses a UTF-16 offset and an optional start time for the new line. Join merges into the previous line. Changed wording clears its speaker check. Removing a mark or line leaves saved words intact.',
    z.strictObject({ itemId: id, edits: z.array(edit).min(1).max(100) }),
    (rows, args) => {
      const item = story(rows, args.itemId)
      const { lines, updated, removed } = applyEdits(item.lines ?? [], args.edits)
      item.lines = lines
      item.updatedAt = Date.now()
      return { itemId: item.id, total: lines.length, updated, removed }
    }, true)

  registry.write('save_story_word',
    'Bookmark a word or phrase with its source line and time. Supply a unique literal phrase, an existing markId, or a zero-based UTF-16 range from inclusive to exclusive. Set markOnly to highlight without creating a vocabulary item.',
    z.strictObject({ itemId: id, lineId: id, ...selection, cue: text(1000).optional(), markOnly: z.boolean().optional() }),
    (rows, args) => {
      const item = story(rows, args.itemId)
      const lines = item.lines ?? []
      const index = indexOfLine(lines, args.lineId)
      const { line, mark } = select(lines[index]!, args)
      const expression = line.text.slice(mark.from, mark.to)
      let linked = mark
      let created = false
      if (!args.markOnly) {
        const known = rows.items.find(other => other.lessonId === item.lessonId && other.origin
          && other.expression.toLocaleLowerCase() === expression.toLocaleLowerCase())
        const word = known ?? addItem(rows, lessonById(rows, item.lessonId), { cue: args.cue, expression, flagged: true })
        if (!known) {
          word.origin = { itemId: item.id, lineId: line.id, at: line.at, context: line.text }
          created = true
        }
        linked = { ...mark, itemId: word.id }
      }
      lines[index] = { ...line, marks: line.marks.map(entry => entry.id === mark.id ? linked : entry) }
      item.updatedAt = Date.now()
      return { storyId: item.id, lineId: line.id, mark: linked, expression, itemId: linked.itemId ?? null, created }
    })

  registry.write('record_speaker_check',
    'Record a speaker’s explicit confirmation of the exact written expression or transcript line. Supply lineId for a telling. A model prediction or a learner’s quiz result is never confirmation. Set confirmedBySpeaker to false to undo the check.',
    z.strictObject({ itemId: id, lineId: id.optional(), exactText: z.string().min(1).max(100_000), confirmedBySpeaker: z.boolean() }),
    (rows, args) => {
      const item = itemById(rows, args.itemId)
      if (!!args.lineId !== (item.kind === 'telling')) throw new ToolError('invalid_item', 'Supply lineId only for a story telling.')
      const lines = item.lines ?? []
      const line = args.lineId ? lines[indexOfLine(lines, args.lineId)] : undefined
      const value = line?.text ?? item.expression
      if (!value.trim() || value !== args.exactText) throw new ToolError('text_mismatch', 'Read the exact current text before recording a check.')
      const now = Date.now()
      const checkedAt = args.confirmedBySpeaker ? now : null
      if (line) line.checkedAt = checkedAt
      else item.checked = checkedAt === null ? null : { text: value, at: checkedAt }
      item.updatedAt = now
      return { itemId: item.id, lineId: line?.id ?? null, checkedAt }
    })
}
