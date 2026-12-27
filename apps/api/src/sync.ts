import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { CLOUD_LIMIT, LIMIT_HEADER, USED_HEADER } from '../../app/src/lib/cloud-usage.ts'
import { BLOCK, validHash } from '../../app/src/lib/library-format.ts'
import { sessionOwner } from './accounts.ts'
import { body, limited, sameOrigin, sessionToken, type Env } from './auth.ts'

const MiB = 1024 * 1024
const staging = 512 * MiB
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
type Bindings = Env['Bindings']

export const sync = new Hono<Env>()

sync.use('*', async (c, next) => {
  if (!sameOrigin(c)) return c.json({ error: 'forbidden' }, 403)
  const session = sessionToken(c)
  const account = session && await sessionOwner(c.env.ACCOUNTS, session)
  if (!account) return c.json({ error: 'signed_out' }, 401)
  // A tab may have missed a sign-out while offline. A newer cookie must never
  // cause that tab's library to cross into the account now using the browser.
  if (account !== c.req.header('X-Glean-Account')) return c.json({ error: 'forbidden' }, 403)
  c.set('account', account)
  const delta = c.req.path === '/api/sync/commit' ? 60 : 1
  if (!(await c.env.SYNC_LIMIT.limit({ key: account, delta })).success) return limited(c, 60)
  if (c.req.method === 'POST' || c.req.method === 'PUT') {
    const type = c.req.method === 'POST' ? 'application/json' : 'application/octet-stream'
    if (c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== type) {
      return c.json({ error: 'invalid_request' }, 415)
    }
  }
  await next()
})

function limit(maxSize: number) {
  return bodyLimit({ maxSize, onError: c => c.json({ error: 'too_large' }, 413) })
}

function hashes(value: unknown, max: number): value is string[] {
  return Array.isArray(value) && value.length <= max && value.every(validHash)
}

// Claim expired staging, interrupted uploads and retired objects in bounded
// batches. Once retired, a key can never be referenced by a new commit. A
// failed or interrupted delete can be retried after the short lease expires.
async function collect({ ACCOUNTS: db, LIBRARY }: Bindings, account: string) {
  const { results } = await db.prepare(`
    UPDATE sync_blocks SET phase = 'retired', expires = unixepoch() + 600
    WHERE object_key IN (
      SELECT object_key FROM sync_blocks WHERE account_id = ? AND expires <= unixepoch()
      ORDER BY expires LIMIT 1000
    ) RETURNING object_key
  `).bind(account).all<{ object_key: string }>()
  if (!results.length) return
  const keys = results.map(row => row.object_key)
  await LIBRARY.delete(keys)
  await db.prepare(`
    DELETE FROM sync_blocks WHERE phase = 'retired' AND account_id = ?
      AND object_key IN (SELECT value FROM json_each(?))
  `).bind(account, JSON.stringify(keys)).run()
}

// The cleanup index covers (account_id, expires). Subtract only pending or
// retired bytes, so polling doesn't walk the live library. Read the value
// alongside its revision, including inside the publication transaction.
const committed = `reserved_bytes - COALESCE((
  SELECT SUM(bytes) FROM sync_blocks WHERE account_id = ?1 AND expires IS NOT NULL
), 0) AS used`

sync.get('/head', async c => {
  const account = c.get('account')
  const device = c.req.header('X-Glean-Device')
  if (!device || !uuid.test(device)) return c.json({ error: 'invalid_device' }, 400)
  const { used, ...head } = await syncHead(c.env, account, device)
  c.header(USED_HEADER, String(used))
  c.header(LIMIT_HEADER, String(CLOUD_LIMIT))
  return c.json(head)
})

export async function syncHead(env: Bindings, account: string, device?: string) {
  const head = await env.ACCOUNTS.prepare(`
    SELECT revision, parts, receipt, ${committed},
      EXISTS(SELECT 1 FROM sync_blocks WHERE account_id = ?1 AND expires <= unixepoch()) AS cleanup
    FROM sync_heads LEFT JOIN sync_receipts
      ON sync_receipts.account_id = sync_heads.account_id AND device = ?2
    WHERE sync_heads.account_id = ?1
  `).bind(account, device ?? null).first<{ revision: number; parts: string; receipt: string | null; cleanup: number; used: number }>()
  if (!head) return { revision: 0, parts: [] as string[], receipt: null, used: 0 }
  if (head.cleanup) await collect(env, account).catch(() => {})
  return { revision: head.revision, parts: JSON.parse(head.parts) as string[], receipt: head.receipt, used: head.used }
}

sync.post('/missing', limit(48 * 1024), async c => {
  const requested = (await body(c)).hashes
  if (!hashes(requested, 512)) return c.json({ error: 'invalid_hashes' }, 400)
  const { results } = await c.env.ACCOUNTS.prepare(`
    SELECT hash FROM sync_blocks WHERE account_id = ? AND phase = 'ready'
      AND hash IN (SELECT value FROM json_each(?))
  `).bind(c.get('account'), JSON.stringify(requested)).all<{ hash: string }>()
  const found = new Set(results.map(row => row.hash))
  return c.json({ missing: [...new Set(requested)].filter(h => !found.has(h)) })
})

sync.get('/blocks/:hash', async c => {
  const digest = c.req.param('hash')
  if (!validHash(digest)) return c.json({ error: 'invalid_hash' }, 400)
  const object = await syncBlock(c.env, c.get('account'), digest)
  if (!object) return c.json({ error: 'not_found' }, 404)
  c.header('Content-Type', 'application/octet-stream')
  c.header('Content-Length', String(object.size))
  return c.body(object.body as unknown as ReadableStream<Uint8Array>)
})

export async function syncBlock(env: Bindings, account: string, digest: string) {
  const key = await env.ACCOUNTS.prepare(`
    SELECT object_key FROM sync_blocks WHERE account_id = ? AND hash = ? AND phase = 'ready'
  `).bind(account, digest).first<string>('object_key')
  return key ? env.LIBRARY.get(key) : null
}

sync.put('/blocks/:hash', limit(BLOCK), async c => {
  const digest = c.req.param('hash')
  if (!validHash(digest)) return c.json({ error: 'invalid_hash' }, 400)
  const result = await putBlock(c.env, c.get('account'), await c.req.arrayBuffer(), digest)
  if ('error' in result) {
    const status = result.error === 'invalid_size' ? 413 : result.error === 'storage_full' ? 507 : 400
    return c.json(result, status)
  }
  return c.body(null, 204)
})

export async function putBlock(env: Bindings, account: string, bytes: ArrayBuffer, expected?: string) {
  if (!bytes.byteLength || bytes.byteLength > BLOCK) return { error: 'invalid_size' } as const
  const sum = await crypto.subtle.digest('SHA-256', bytes)
  const digest = Array.from(new Uint8Array(sum), b => b.toString(16).padStart(2, '0')).join('')
  if (expected !== undefined && digest !== expected) return { error: 'hash_mismatch' } as const

  const db = env.ACCOUNTS
  const key = crypto.randomUUID()
  // Do not send anything to R2 until D1 has accounted for its size. The
  // reservation stays collectible even if the request stops after the PUT.
  const [, , existing, reserved] = await db.batch([
    db.prepare('INSERT OR IGNORE INTO sync_heads(account_id) VALUES (?)').bind(account),
    // Retrying an interrupted upload renews the staging lease atomically
    // with lookup. Already published blocks must never get an expiry.
    db.prepare(`
      UPDATE sync_blocks SET expires = unixepoch() + 86400
      WHERE account_id = ? AND hash = ? AND phase = 'ready' AND expires IS NOT NULL
    `).bind(account, digest),
    db.prepare(`SELECT 1 FROM sync_blocks WHERE account_id = ? AND hash = ? AND phase = 'ready'`).bind(account, digest),
    db.prepare(`
      INSERT INTO sync_blocks(object_key, account_id, hash, bytes, phase, expires)
      SELECT ?1, ?2, ?3, ?4, 'writing', unixepoch() + 86400 FROM sync_heads
      WHERE account_id = ?2 AND reserved_bytes + ?4 <= ?5 AND block_count < 30000
        AND NOT EXISTS (SELECT 1 FROM sync_blocks WHERE account_id = ?2 AND hash = ?3 AND phase = 'ready')
      RETURNING object_key
    `).bind(key, account, digest, bytes.byteLength, CLOUD_LIMIT + staging),
  ])
  if (existing!.results.length) return { digest }
  if (!reserved!.results.length) return { error: 'storage_full' } as const
  await env.LIBRARY.put(key, bytes, { sha256: sum })
  // Concurrent uploads of the same bytes can finish in either order. Publish
  // only one, and retire the redundant object without touching the winner.
  const won = await db.prepare(`
    UPDATE sync_blocks SET phase = 'ready'
    WHERE object_key = ? AND phase = 'writing'
      AND NOT EXISTS (SELECT 1 FROM sync_blocks WHERE account_id = ? AND hash = ? AND phase = 'ready')
    RETURNING object_key
  `).bind(key, account, digest).first()
  if (!won) {
    await db.prepare("UPDATE sync_blocks SET phase = 'retired', expires = 0 WHERE object_key = ? AND phase = 'writing'").bind(key).run()
    await collect(env, account).catch(() => {})
  }
  return { digest }
}

sync.post('/commit', limit(2 * MiB), async c => {
  const device = c.req.header('X-Glean-Device')
  const { revision, write, parts, media } = await body(c)
  if (!device || !uuid.test(device) || typeof write !== 'string' || !uuid.test(write)
    || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0
    || !hashes(parts, 8) || !parts.length || !hashes(media, 24_000)) {
    return c.json({ error: 'invalid_commit' }, 400)
  }
  const result = await commitBlocks(c.env, c.get('account'), revision, parts, media, { device, write })
  if ('error' in result) return c.json(result, result.error === 'storage_full' ? 507 : 409)
  c.header(USED_HEADER, String(result.used))
  c.header(LIMIT_HEADER, String(CLOUD_LIMIT))
  return c.json({ revision: result.revision })
})

// Agent publications are peers of a browser sync. Only a browser needs a
// device receipt for recovering an interrupted local IndexedDB transaction.
export async function commitBlocks(env: Bindings, account: string, revision: number, parts: string[], media: string[],
  receipt?: { device: string; write: string }, draftId?: string) {
  const db = env.ACCOUNTS
  const required = [...new Set([...parts, ...media])]
  // A transaction proposes a complete block set only for the expected
  // revision. NULL means a conflict, [] means over quota. The set is never
  // empty on success. Clearing it in the same batch also clears the guard
  // that authorizes every write below. Only changed blocks are updated.
  const accepted = "SELECT pending FROM sync_heads WHERE account_id = ?1 AND pending <> '[]'"
  const result = await db.batch<{ full: number; revision: number; used: number }>([
    db.prepare(`
      UPDATE sync_heads SET pending = (
        SELECT CASE
          WHEN COUNT(*) <> ?4 THEN NULL
          WHEN SUM(bytes) > ?5 THEN '[]'
          WHEN ?6 IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sync_receipts WHERE account_id = ?1 AND device = ?6)
            AND (SELECT COUNT(*) FROM sync_receipts WHERE account_id = ?1) >= 256 THEN '[]'
          ELSE ?3 END
        FROM sync_blocks WHERE account_id = ?1 AND phase = 'ready'
          AND hash IN (SELECT value FROM json_each(?3))
      )
      WHERE account_id = ?1 AND revision = ?2 AND (?7 IS NULL OR EXISTS (
        SELECT 1 FROM lesson_drafts WHERE account_id = ?1 AND id = ?7 AND content IS NOT NULL
          AND expires_at > unixepoch() AND lease_until <= unixepoch()
      ))
      RETURNING pending = '[]' AS full
    `).bind(account, revision, JSON.stringify(required), required.length, CLOUD_LIMIT, receipt?.device ?? null, draftId ?? null),
    db.prepare(`
      UPDATE sync_blocks SET expires = NULL WHERE account_id = ?1 AND phase = 'ready' AND expires IS NOT NULL
        AND hash IN (SELECT value FROM json_each((${accepted})))
    `).bind(account),
    db.prepare(`
      UPDATE sync_blocks SET phase = 'retired', expires = 0
      WHERE account_id = ?1 AND phase = 'ready' AND expires IS NULL AND EXISTS (${accepted})
        AND hash NOT IN (SELECT value FROM json_each((${accepted})))
    `).bind(account),
    db.prepare(`
      INSERT INTO sync_receipts(account_id, device, receipt)
      SELECT ?1, ?2, ?3 WHERE ?2 IS NOT NULL AND EXISTS (${accepted})
      ON CONFLICT(account_id, device) DO UPDATE SET receipt = excluded.receipt
    `).bind(account, receipt?.device ?? null, receipt?.write ?? null),
    // Consume the draft in the same transaction as the revision change.
    // The guarded update above will skip a draft claimed by a browser.
    ...(draftId ? [db.prepare(`
      UPDATE lesson_drafts SET content = NULL, lease = NULL, lease_until = 0
      WHERE account_id = ?1 AND id = ?2 AND EXISTS (${accepted})
    `).bind(account, draftId)] : []),
    db.prepare(`
      UPDATE sync_heads SET revision = revision + 1, parts = ?2, pending = NULL
      WHERE account_id = ?1 AND pending <> '[]' RETURNING revision, ${committed}
    `).bind(account, JSON.stringify(parts)),
    db.prepare("UPDATE sync_heads SET pending = NULL WHERE account_id = ? AND pending = '[]'").bind(account),
  ])
  const [proposal, , retired] = result
  const saved = result.at(-2)!
  if (proposal!.results[0]?.full) return { error: 'storage_full' } as const
  if (!saved.results.length) return { error: 'conflict' } as const
  if (retired!.meta.changes) await collect(env, account).catch(() => {})
  return { revision: saved.results[0]!.revision, used: saved.results[0]!.used }
}
