import { z } from 'zod'
import { BLOCK, IMAGE_TYPE, LARGEST_FILE, SOUND_TYPE, type FileInfo } from '../../app/src/lib/library-format.ts'
import type { Clip, Item, Lesson, MediaRef } from '../../app/src/lib/types.ts'
import { find, id, itemById, lessonById, stamp, ToolError, type Context, type Registry, type Rows } from './agent-tools.ts'
import { blockSizes, readBlock, stageBlock } from './cloud-library.ts'

const MAX_READ = 1024 * 1024
export const part = z.string().min(4).max(4 * Math.ceil(BLOCK / 3)).describe('Standard padded base64, up to 4 MiB decoded. Omit the data URL prefix.')
const invalid = (message: string) => new ToolError('invalid_media', message)

export async function stagePart(env: Context['env'], account: string, data: string) {
  let binary: string
  try {
    binary = atob(data)
  } catch {
    throw invalid('Use standard base64.')
  }
  // atob accepts whitespace and missing padding. Require a canonical encoding
  // so a malformed or truncated field never becomes a different recording.
  if (!binary.length || binary.length > BLOCK || btoa(binary) !== data) throw invalid('Provide a complete base64 part up to 4 MiB.')
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return { hash: await stageBlock(env, account, bytes.buffer), size: bytes.length }
}

const selector = {
  mediaId: id.optional(), clipId: id.optional(),
  itemId: id.optional().describe('Photo on this item. Use clipId for a recording.'),
  lessonId: id.optional(), photoIndex: z.number().int().nonnegative().optional().describe('Zero-based index in the lesson photos.'),
}
const select = z.strictObject(selector)
type Owner = { ref: MediaRef } & ({ clip: Clip } | { item: Item } | { lesson: Lesson; index: number })

// Resolve only references in this revision. A caller cannot supply an R2 key
// or read a block left over from an interrupted upload.
function locate(rows: Rows, { mediaId, clipId, itemId, lessonId, photoIndex }: z.infer<typeof select>): Owner {
  if ([mediaId, clipId, itemId, lessonId].filter(Boolean).length !== 1 || !!lessonId !== (photoIndex !== undefined)) {
    throw invalid('Choose a mediaId, clipId, itemId, or lessonId with photoIndex.')
  }
  const matches = (ref?: MediaRef | null) => ref?.kind === 'blob' && ref.id === mediaId
  const clip = clipId ? find(rows.clips, clipId, 'Recording') : mediaId && rows.clips.find(c => matches(c.media))
  if (clip) return { ref: clip.media, clip }
  const item = itemId ? itemById(rows, itemId) : mediaId && rows.items.find(i => matches(i.image))
  if (item && item.image) return { ref: item.image, item }
  for (const lesson of lessonId ? [lessonById(rows, lessonId)] : rows.lessons) {
    const index = photoIndex ?? lesson.photos?.findIndex(matches) ?? -1
    const ref = lesson.photos?.[index]
    if (ref) return { ref, lesson, index }
  }
  throw new ToolError('not_found', 'The requested photo or recording is not in the library.')
}

async function readRange(ctx: Context, file: FileInfo, offset: number, end: number) {
  const bytes = new Uint8Array(end - offset)
  for (let pos = offset; pos < end;) {
    const i = Math.floor(pos / BLOCK)
    const block = new Uint8Array(await readBlock(ctx.env, ctx.account, file.hashes[i]!))
    if (block.length !== Math.min(BLOCK, file.size - i * BLOCK)) throw invalid('The stored media length changed.')
    const slice = block.subarray(pos % BLOCK, pos % BLOCK + end - pos)
    bytes.set(slice, pos - offset)
    pos += slice.length
  }
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}

const attach = z.strictObject({
  itemId: id.optional(), lessonId: id.optional(),
  type: z.string().min(1).max(100).describe('MIME type, e.g. audio/wav or image/jpeg.'),
  seconds: z.number().nonnegative().optional(), data: part.optional(),
  hashes: z.array(z.string().regex(/^[0-9a-f]{64}$/)).min(1).max(LARGEST_FILE / BLOCK).optional(),
  prefer: z.boolean().optional().describe('Make the new recording the practice take. Defaults to true.'),
  replace: z.boolean().optional().describe('Required to replace an existing item photo.'),
})

async function describe(ctx: Context, { data, hashes, type }: z.infer<typeof attach>): Promise<FileInfo> {
  if (data && !hashes) {
    const { hash, size } = await stagePart(ctx.env, ctx.account, data)
    return { id: crypto.randomUUID(), hashes: [hash], size, type }
  }
  if (!hashes || data) throw invalid('Provide either data or a list of staged hashes.')
  const sizes = await blockSizes(ctx.env, ctx.account, hashes)
  if (sizes.slice(0, -1).some(size => size !== BLOCK)) throw invalid('Only the last part can be shorter than 4 MiB.')
  return { id: crypto.randomUUID(), hashes, size: sizes.reduce((a, b) => a + b, 0), type }
}

function forget(ctx: Context, ref: MediaRef | null) {
  if (ref?.kind === 'blob') ctx.manifest.files = ctx.manifest.files.filter(file => file.id !== ref.id)
}

async function add(rows: Rows, args: z.infer<typeof attach>, ctx: Context) {
  if (!!args.itemId === !!args.lessonId) throw invalid('Specify either itemId or lessonId.')
  const image = IMAGE_TYPE.test(args.type)
  if (!image && !SOUND_TYPE.test(args.type)) throw invalid('Use JPEG, PNG, WebP, GIF, audio, MP4 or WebM.')
  if (!image && (args.lessonId || args.replace)) throw invalid('Attach recordings to an item. Each recording is a new take.')
  if (image && (args.seconds !== undefined || args.prefer !== undefined)) throw invalid('Only recordings have a duration or preferred take.')
  const owner = args.lessonId ? lessonById(rows, args.lessonId) : itemById(rows, args.itemId!)
  if ('languageId' in owner) {
    if (args.replace) throw invalid('Use replace only for an item photo. Use remove_media to remove a lesson photo.')
    if ((owner.photos?.length ?? 0) >= 500) throw invalid('A lesson can hold up to 500 photos.')
  } else if (image && owner.image && !args.replace) throw invalid('The item has a photo. Set replace to true to replace it.')

  const file = await describe(ctx, args)
  const media = { kind: 'blob' as const, id: file.id }
  const result = { mediaId: file.id, size: file.size, type: file.type }
  ctx.manifest.files.push(file)
  if ('languageId' in owner) {
    const lesson = owner
    const photos = lesson.photos ??= []
    photos.push(media)
    lesson.updatedAt = Date.now()
    return { ...result, lessonId: lesson.id, photoIndex: photos.length - 1 }
  }

  const item = owner
  item.updatedAt = Date.now()
  if (image) {
    forget(ctx, item.image)
    item.image = media
    return { ...result, itemId: item.id }
  }
  const clip: Clip = { ...stamp(), itemId: item.id, media, seconds: args.seconds ?? null, source: 'imported' }
  // A null choice means the newest recording, so pin the old fallback when
  // the caller specifically asks to keep it as the practice take.
  if (args.prefer !== false) item.mainClipId = clip.id
  else if (!item.mainClipId) {
    const takes = rows.clips.filter(c => c.itemId === item.id)
    item.mainClipId = takes.sort((a, b) => b.createdAt - a.createdAt)[0]?.id ?? null
  }
  rows.clips.push(clip)
  return { ...result, itemId: clip.itemId, clipId: clip.id }
}

export function mediaTools({ read, write }: Registry) {
  read('read_media', 'Read a photo or recording in base64 byte ranges up to 1 MiB. Decode each range separately and continue at nextOffset until null. Public examples return a URL.', z.strictObject({
    ...selector, offset: z.number().int().nonnegative().optional(), length: z.number().int().min(1).max(MAX_READ).optional(),
    inline: z.boolean().optional().describe('Return a complete small image or audio file as an MCP attachment instead of base64 text.'),
  }), async (rows, args, ctx) => {
    const { ref } = locate(rows, args)
    if (ref.kind === 'asset') return {
      url: new URL(ref.path, ctx.origin).href, type: ref.path.endsWith('.jpg') ? 'image/jpeg' : 'audio/wav', nextOffset: null,
    }
    const file = find(ctx.manifest.files, ref.id, 'Media')
    const offset = args.offset ?? 0
    if (offset >= file.size) throw invalid('The byte offset must be smaller than the file size.')
    const end = Math.min(file.size, offset + (args.length ?? MAX_READ))
    const data = await readRange(ctx, file, offset, end)
    const result = { mediaId: file.id, type: file.type, size: file.size, offset, length: end - offset, nextOffset: end === file.size ? null : end }
    if (args.inline && offset === 0 && end === file.size && !file.type.startsWith('video/')) {
      ctx.attachment = { type: IMAGE_TYPE.test(file.type) ? 'image' : 'audio', mimeType: file.type, data }
      return { ...result, inline: true }
    }
    return { ...result, data }
  })

  write('attach_media', 'Add a photo to an item or lesson, or a recording to an item or story. Supply data up to 4 MiB or ordered hashes from stage_media_part up to 256 MiB.', attach, add, true)

  write('remove_media', 'Remove one recording or photo. Keep the item, its transcript and the other takes.', select, (rows, args, ctx) => {
    const owner = locate(rows, args)
    if ('clip' in owner) {
      const item = itemById(rows, owner.clip.itemId)
      if (item.mainClipId === owner.clip.id) {
        item.mainClipId = null
        item.updatedAt = Date.now()
      }
      rows.clips.splice(rows.clips.indexOf(owner.clip), 1)
    } else if ('item' in owner) {
      owner.item.image = null
      owner.item.updatedAt = Date.now()
    } else {
      owner.lesson.photos!.splice(owner.index, 1)
      owner.lesson.updatedAt = Date.now()
    }
    forget(ctx, owner.ref)
    return { removed: true }
  }, true)
}
