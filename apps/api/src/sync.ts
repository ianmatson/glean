import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { sessionOwner } from './accounts.ts'
import { body, limited, sameOrigin, sessionToken, type Env } from './auth.ts'

const MiB = 1024 * 1024
const quota = 5 * 1024 * MiB
const staging = 512 * MiB
const hash = /^[a-f0-9]{64}$/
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
  return Array.isArray(value) && value.length <= max && value.every(x => typeof x === 'string' && hash.test(x))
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

sync.get('/head', async c => {
  const account = c.get('account')
  const device = c.req.header('X-Glean-Device')
  if (!device || !uuid.test(device)) return c.json({ error: 'invalid_device' }, 400)
  const head = await c.env.ACCOUNTS.prepare(`
    SELECT revision, parts, receipt,
      EXISTS(SELECT 1 FROM sync_blocks WHERE account_id = ?1 AND expires <= unixepoch()) AS cleanup
    FROM sync_heads LEFT JOIN sync_receipts
      ON sync_receipts.account_id = sync_heads.account_id AND device = ?2
    WHERE sync_heads.account_id = ?1
  `).bind(account, device).first<{ revision: number; parts: string; receipt: string | null; cleanup: number }>()
  if (!head) return c.json({ revision: 0, parts: [], receipt: null })
  if (head.cleanup) await collect(c.env, account).catch(() => {})
  return c.json({ revision: head.revision, parts: JSON.parse(head.parts), receipt: head.receipt })
})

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
  if (!hash.test(digest)) return c.json({ error: 'invalid_hash' }, 400)
  const key = await c.env.ACCOUNTS.prepare(`
    SELECT object_key FROM sync_blocks WHERE account_id = ? AND hash = ? AND phase = 'ready'
  `).bind(c.get('account'), digest).first<string>('object_key')
  const object = key && await c.env.LIBRARY.get(key)
  if (!object) return c.json({ error: 'not_found' }, 404)
  c.header('Content-Type', 'application/octet-stream')
  c.header('Content-Length', String(object.size))
  return c.body(object.body as unknown as ReadableStream<Uint8Array>)
})

sync.put('/blocks/:hash', limit(4 * MiB), async c => {
  const digest = c.req.param('hash')
  if (!hash.test(digest)) return c.json({ error: 'invalid_hash' }, 400)
  const bytes = await c.req.arrayBuffer()
  if (!bytes.byteLength || bytes.byteLength > 4 * MiB) return c.json({ error: 'invalid_size' }, 413)
  const sum = await crypto.subtle.digest('SHA-256', bytes)
  if (Array.from(new Uint8Array(sum), b => b.toString(16).padStart(2, '0')).join('') !== digest) {
    return c.json({ error: 'hash_mismatch' }, 400)
  }

  const db = c.env.ACCOUNTS
  const account = c.get('account')
  const key = crypto.randomUUID()
  // Do not send anything to R2 until D1 has accounted for its size. The
  // reservation stays collectible even if the request stops after the PUT.
  const [, existing, reserved] = await db.batch([
    db.prepare('INSERT OR IGNORE INTO sync_heads(account_id) VALUES (?)').bind(account),
    db.prepare(`SELECT 1 FROM sync_blocks WHERE account_id = ? AND hash = ? AND phase = 'ready'`).bind(account, digest),
    db.prepare(`
      INSERT INTO sync_blocks(object_key, account_id, hash, bytes, phase, expires)
      SELECT ?1, ?2, ?3, ?4, 'writing', unixepoch() + 86400 FROM sync_heads
      WHERE account_id = ?2 AND reserved_bytes + ?4 <= ?5 AND block_count < 30000
        AND NOT EXISTS (SELECT 1 FROM sync_blocks WHERE account_id = ?2 AND hash = ?3 AND phase = 'ready')
      RETURNING object_key
    `).bind(key, account, digest, bytes.byteLength, quota + staging),
  ])
  if (existing!.results.length) return c.body(null, 204)
  if (!reserved!.results.length) return c.json({ error: 'storage_full' }, 507)
  await c.env.LIBRARY.put(key, bytes, { sha256: sum })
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
    await collect(c.env, account).catch(() => {})
  }
  return c.body(null, 204)
})

sync.post('/commit', limit(2 * MiB), async c => {
  const device = c.req.header('X-Glean-Device')
  const { revision, write, parts, media } = await body(c)
  if (!device || !uuid.test(device) || typeof write !== 'string' || !uuid.test(write)
    || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0
    || !hashes(parts, 8) || !parts.length || !hashes(media, 24_000)) {
    return c.json({ error: 'invalid_commit' }, 400)
  }
  const db = c.env.ACCOUNTS
  const account = c.get('account')
  const required = [...new Set([...parts, ...media])]
  // A transaction proposes a complete block set only for the expected
  // revision. NULL means a conflict, [] means over quota. The set is never
  // empty on success. Clearing it in the same batch also clears the guard
  // that authorizes every write below. Only changed blocks are updated.
  const accepted = "SELECT pending FROM sync_heads WHERE account_id = ?1 AND pending <> '[]'"
  const [proposal, , retired, , saved] = await db.batch<{ full: number; revision: number }>([
    db.prepare(`
      UPDATE sync_heads SET pending = (
        SELECT CASE
          WHEN COUNT(*) <> ?4 THEN NULL
          WHEN SUM(bytes) > ?5 THEN '[]'
          WHEN NOT EXISTS(SELECT 1 FROM sync_receipts WHERE account_id = ?1 AND device = ?6)
            AND (SELECT COUNT(*) FROM sync_receipts WHERE account_id = ?1) >= 256 THEN '[]'
          ELSE ?3 END
        FROM sync_blocks WHERE account_id = ?1 AND phase = 'ready'
          AND hash IN (SELECT value FROM json_each(?3))
      )
      WHERE account_id = ?1 AND revision = ?2
      RETURNING pending = '[]' AS full
    `).bind(account, revision, JSON.stringify(required), required.length, quota, device),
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
      SELECT ?1, ?2, ?3 WHERE EXISTS (${accepted})
      ON CONFLICT(account_id, device) DO UPDATE SET receipt = excluded.receipt
    `).bind(account, device, write),
    db.prepare(`
      UPDATE sync_heads SET revision = revision + 1, parts = ?2, pending = NULL
      WHERE account_id = ?1 AND pending <> '[]' RETURNING revision
    `).bind(account, JSON.stringify(parts)),
    db.prepare("UPDATE sync_heads SET pending = NULL WHERE account_id = ? AND pending = '[]'").bind(account),
  ])
  if (proposal!.results[0]?.full) return c.json({ error: 'storage_full' }, 507)
  if (!saved!.results.length) return c.json({ error: 'conflict' }, 409)
  if (retired!.meta.changes) await collect(c.env, account).catch(() => {})
  return c.json({ revision: saved!.results[0]!.revision })
})
