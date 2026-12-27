import { z } from 'zod'
import type { Item, Lesson } from '../../app/src/lib/types.ts'
import type { Env } from './auth.ts'
import type { Manifest } from './cloud-library.ts'

export type Rows = Manifest['rows']
export type Context = {
  env: Env['Bindings']
  account: string
  origin: string
  manifest: Manifest
  acceptDraftId?: string
  attachment?: { type: 'audio' | 'image', mimeType: string, data: string }
}
export class ToolError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}
type Result = Record<string, unknown>
type Register = <S extends z.ZodObject>(
  name: string, description: string, schema: S,
  run: (rows: Rows, args: z.infer<S>, ctx: Context) => Result | Promise<Result>,
  destructive?: boolean,
) => void
export interface Registry { read: Register; write: Register }

export const id = z.string().max(200).regex(/^[\w-]+$/)
export const text = (max: number) => z.string().trim().max(max).refine(value =>
  value.isWellFormed() && !/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(value), 'Use plain text.')
export const paging = {
  offset: z.number().int().nonnegative().optional(),
  limit: z.number().int().min(1).max(100).optional(),
}
export function page<T>(values: T[], { offset = 0, limit = 30 }: { offset?: number, limit?: number }) {
  const end = offset + limit
  return { results: values.slice(offset, end), total: values.length, nextOffset: end < values.length ? end : null }
}

export function find<T extends { id: string }>(values: T[], key: string, label: string): T {
  const value = values.find(row => row.id === key)
  if (!value) throw new ToolError('not_found', label + ' not found. Refresh the library.')
  return value
}
export const itemById = (rows: Rows, key: string) => find(rows.items, key, 'Item')
export const lessonById = (rows: Rows, key: string) => find(rows.lessons, key, 'Lesson')
export function stamp() {
  const now = Date.now()
  return { id: crypto.randomUUID(), createdAt: now, updatedAt: now }
}

export type Entry = Partial<Pick<Item, 'cue' | 'expression' | 'note' | 'flagged'>>
export function addItems(rows: Rows, lesson: Lesson, entries: Entry[]): Item[] {
  let order = 0
  for (const item of rows.items) if (item.lessonId === lesson.id) order = Math.max(order, item.order + 1)
  const items = entries.map(({ cue = '', expression = '', note = '', flagged = false }): Item => ({
    ...stamp(), lessonId: lesson.id, order: order++, cue, expression, note, flagged,
    image: null, mainClipId: null, right: 0, missed: 0,
  }))
  rows.items.push(...items)
  lesson.updatedAt = Date.now()
  return items
}

export function addItem(rows: Rows, lesson: Lesson, entry: Entry) {
  return addItems(rows, lesson, [entry])[0]!
}
