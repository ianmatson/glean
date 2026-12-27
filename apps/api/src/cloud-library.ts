import {
  BLOCK, checked, LIMITS, parseManifest, sha256, SyncError, validHash, type Manifest,
} from '../../app/src/lib/library-format.ts'
import type { Env } from './auth.ts'
import { commitBlocks, putBlock, syncBlock, syncHead } from './sync.ts'

export type { Manifest }
export type Snapshot = { revision: number; manifest: Manifest }
type Bindings = Env['Bindings']

class LibraryError extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

export async function stageBlock(env: Bindings, account: string, bytes: ArrayBuffer): Promise<string> {
  const result = await putBlock(env, account, bytes)
  if (result.error) throw new LibraryError(result.error)
  return result.digest
}

export async function readBlock(env: Bindings, account: string, hash: string): Promise<ArrayBuffer> {
  if (!validHash(hash)) throw new LibraryError('invalid_hash')
  const object = await syncBlock(env, account, hash)
  if (!object) throw new LibraryError('not_found')
  if (!object.size || object.size > BLOCK) throw new LibraryError('invalid_size')
  const bytes = await object.arrayBuffer()
  if (await sha256(bytes) !== hash) throw new LibraryError('hash_mismatch')
  return bytes
}

/** Check attachment lengths in one account-scoped query, without retrieving
 * the recordings. A file may contain the same block more than once. */
export async function blockSizes(env: Bindings, account: string, hashes: string[]): Promise<number[]> {
  if (!hashes.length) return []
  if (hashes.length > 24_000 || !hashes.every(validHash)) throw new LibraryError('invalid_hash')
  const data = await env.ACCOUNTS.prepare(`
    SELECT json_group_array(bytes) AS sizes FROM (
      SELECT bytes FROM json_each(?1) AS part
      LEFT JOIN sync_blocks ON account_id = ?2 AND phase = 'ready' AND hash = part.value
      ORDER BY part.key
    )
  `).bind(JSON.stringify(hashes), account).first<string>('sizes')
  const sizes: number[] = JSON.parse(data ?? '[]')
  if (sizes.length !== hashes.length || !sizes.every(Number.isSafeInteger)) throw new LibraryError('not_found')
  return sizes
}

// Browser backup validation reconstructs known fields. An agent will often
// republish this whole snapshot after changing just one word. Refuse a newer
// format, even nested fields in a transcript, rather than discard any data.
function checkFields(original: unknown, clean: unknown): void {
  if (original === clean || original === undefined) return
  if (!original || !clean || typeof original !== 'object' || typeof clean !== 'object') throw new LibraryError('invalid_manifest')
  if (Array.isArray(original)) {
    if (!Array.isArray(clean) || original.length !== clean.length) throw new LibraryError('invalid_manifest')
    // Validation sorts files and recall events. Compare those by identity
    // so a newly attached recording can have any number of blocks.
    if (original.some((entry, i) => entry?.id !== clean[i]?.id)) {
      const byId = new Map(clean.map(entry => [entry.id, entry]))
      for (const entry of original) checkFields(entry, byId.get(entry.id))
    } else original.forEach((entry, i) => checkFields(entry, clean[i]))
    return
  }
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) continue
    if (!Object.hasOwn(clean, key)) throw new LibraryError('unsupported_manifest')
    checkFields(value, (clean as Record<string, unknown>)[key])
  }
}

function validate(input: Manifest): Manifest {
  if (input?.version !== 1) throw new LibraryError('unsupported_manifest')
  let manifest: Manifest
  try {
    manifest = checked(input)
  } catch (error) {
    throw new LibraryError(error instanceof SyncError ? 'too_large' : 'invalid_manifest')
  }
  checkFields(input, manifest)
  return manifest
}

// Fetch one compressed block at a time and feed the decompressor in small
// slices. parseManifest bounds decoded bytes, including very compressible data.
async function decode(env: Bindings, account: string, parts: string[]): Promise<Manifest> {
  let index = 0
  let remaining = new Uint8Array()
  const stream = new ReadableStream<BufferSource>({
    async pull(controller) {
      if (!remaining.length) {
        if (index === parts.length) return controller.close()
        remaining = new Uint8Array(await readBlock(env, account, parts[index++]!))
      }
      controller.enqueue(remaining.subarray(0, 4096))
      remaining = remaining.subarray(4096)
    },
  })
  try {
    return await parseManifest(stream.pipeThrough(new DecompressionStream('gzip')))
  } catch (error) {
    if (error instanceof LibraryError) throw error
    if (error instanceof SyncError) throw new LibraryError('too_large')
    throw new LibraryError('invalid_manifest')
  }
}

export async function loadLibrary(env: Bindings, account: string): Promise<Snapshot> {
  const { revision, manifest } = await loadMeasuredLibrary(env, account)
  return { revision, manifest }
}

export async function loadMeasuredLibrary(env: Bindings, account: string): Promise<Snapshot & { used: number }> {
  const { revision, parts, used } = await syncHead(env, account)
  if (!Number.isSafeInteger(revision) || revision < 0 || !Array.isArray(parts)
    || parts.length > 8 || !parts.every(validHash) || !!revision !== !!parts.length) throw new LibraryError('invalid_manifest')
  if (!revision) {
    return { used, revision, manifest: { version: 1, rows: { languages: [], lessons: [], items: [], clips: [] }, files: [] } }
  }
  try {
    return { used, revision, manifest: validate(await decode(env, account, parts)) }
  } catch (error) {
    // The old manifest can be retired between fetching its head and its bytes.
    if ((await syncHead(env, account)).revision !== revision) throw new LibraryError('conflict')
    throw error
  }
}

export async function publishLibrary(env: Bindings, account: string, expectedRevision: number, input: Manifest, draftId?: string): Promise<number> {
  // Short-circuit stale edits before staging anything. The transaction checks
  // again after uploads and only pins blocks still present in this account.
  if ((await syncHead(env, account)).revision !== expectedRevision) throw new LibraryError('conflict')
  const manifest = validate(input)
  const media = manifest.files.flatMap(file => file.hashes)
  const sizes = await blockSizes(env, account, media)
  let position = 0
  for (const file of manifest.files) {
    for (let i = 0; i < file.hashes.length; i++) {
      if (sizes[position++] !== Math.min(BLOCK, file.size - i * BLOCK)) throw new LibraryError('invalid_media')
    }
  }

  // IndexedDB returns rows in key order. Match its order so an unchanged
  // browser does not immediately republish this revision on the next pull.
  for (const list of Object.values(manifest.rows)) list.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const body = new Blob([JSON.stringify(manifest)])
  if (body.size > LIMITS.library) throw new LibraryError('too_large')
  const compressed = await new Response(body.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
  if (compressed.byteLength > 8 * BLOCK) throw new LibraryError('too_large')
  const parts: string[] = []
  for (let i = 0; i < compressed.byteLength; i += BLOCK) {
    parts.push(await stageBlock(env, account, compressed.byteLength <= BLOCK ? compressed : compressed.slice(i, i + BLOCK)))
  }
  const outcome = await commitBlocks(env, account, expectedRevision, parts, media, undefined, draftId)
  if (outcome.error) throw new LibraryError(outcome.error)
  return outcome.revision
}
