import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { sessionOwner } from './accounts.ts'
import { body, limited, sameOrigin, sessionToken, type Env } from './auth.ts'

type Database = Env['Bindings']['ACCOUNTS']
export type Proposal = {
  title: string
  language: string
  level: 'words' | 'routines'
  entries: { cue: string; expression: string; note: string }[]
}

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const lifetime = 7 * 24 * 3600

function expire(db: Database) {
  return db.prepare('DELETE FROM lesson_drafts WHERE expires_at <= unixepoch()')
}

/** The same proposal from this account gets the same review URL on retry. */
export async function propose(db: Database, account: string, proposal: Proposal) {
  const content = JSON.stringify(proposal)
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(account + ':' + content))
  const fingerprint = btoa(String.fromCharCode(...new Uint8Array(hash)))
  const result = await db.batch<{ id: string }>([
    expire(db),
    db.prepare(`
      INSERT INTO lesson_drafts (id, account_id, fingerprint, content, created_at, expires_at)
      SELECT ?1, ?2, ?3, ?4, unixepoch(), unixepoch() + ?5
      WHERE (SELECT COUNT(*) FROM lesson_drafts WHERE account_id = ?2 AND content IS NOT NULL) < 25
        AND (SELECT COUNT(*) FROM lesson_drafts WHERE account_id = ?2) < 500
      ON CONFLICT(account_id, fingerprint) DO NOTHING
    `).bind(crypto.randomUUID(), account, fingerprint, content, lifetime),
    db.prepare('SELECT id FROM lesson_drafts WHERE account_id = ? AND fingerprint = ?').bind(account, fingerprint),
  ])
  return result[2]?.results[0]?.id
}

// These browser routes use the learner's session. MCP calls the shared
// inbox functions with the account from its own authorization grant.
export const drafts = new Hono<Env>()
drafts.use('*', bodyLimit({ maxSize: 1024, onError: c => c.json({ error: 'too_large' }, 413) }))
drafts.use('*', async (c, next) => {
  if (!sameOrigin(c)) return c.json({ error: 'forbidden' }, 403)
  const session = sessionToken(c)
  const account = session && await sessionOwner(c.env.ACCOUNTS, session)
  if (!account) return c.json({ error: 'signed_out' }, 401)
  if (account !== c.req.header('X-Glean-Account')) return c.json({ error: 'forbidden' }, 403)
  if (!(await c.env.SYNC_LIMIT.limit({ key: 'drafts/' + account, delta: 30 })).success) return limited(c, 60)
  c.set('account', account)
  await next()
})

export async function listDrafts(db: Database, account: string) {
  const rows = await db.batch([
    expire(db),
    db.prepare(`
      SELECT id, json_extract(content, '$.title') AS title, json_extract(content, '$.language') AS language,
             json_extract(content, '$.level') AS level, json_array_length(content, '$.entries') AS count,
             created_at * 1000 AS createdAt, expires_at * 1000 AS expiresAt
      FROM lesson_drafts WHERE account_id = ? AND content IS NOT NULL AND expires_at > unixepoch()
      ORDER BY created_at DESC, rowid DESC LIMIT 25
    `).bind(account),
  ])
  return rows[1]!.results
}

export async function getDraft(db: Database, account: string, id: string) {
  const row = uuid.test(id) && await db.prepare(`
    SELECT content, created_at * 1000 AS createdAt, expires_at * 1000 AS expiresAt
    FROM lesson_drafts WHERE account_id = ? AND id = ? AND expires_at > unixepoch()
  `).bind(account, id).first<{ content: string | null; createdAt: number; expiresAt: number }>()
  if (!row) return undefined
  const { content, createdAt, expiresAt } = row
  return content ? { ...JSON.parse(content) as Proposal, id, createdAt, expiresAt } : null
}

const match = 'account_id = ?1 AND id = ?2 AND expires_at > unixepoch() AND content IS NOT NULL'
export function discard(db: Database, account: string, id: string) {
  return db.prepare('DELETE FROM lesson_drafts WHERE ' + match + ' AND lease_until <= unixepoch()').bind(account, id)
}

drafts.get('/', async c => c.json({ drafts: await listDrafts(c.env.ACCOUNTS, c.get('account')) }))

drafts.get('/:id', async c => {
  const draft = await getDraft(c.env.ACCOUNTS, c.get('account'), c.req.param('id'))
  return draft === undefined ? c.json({ error: 'not_found' }, 404) : c.json({ draft })
})

drafts.post('/:id/:action', async c => {
  if (c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return c.json({ error: 'invalid_request' }, 415)
  }
  const { accountId, lease } = await body(c)
  const { id, action } = c.req.param()
  const account = c.get('account')
  if (account !== accountId) return c.json({ error: 'forbidden' }, 403)
  if (!uuid.test(id)) return c.json({ error: 'not_found' }, 404)
  const db = c.env.ACCOUNTS
  const free = '(lease_until <= unixepoch() OR lease = ?3)'
  // Serialize the short review-to-IndexedDB handoff across devices. A crash
  // leaves a retryable draft, never a permanently consumed import ticket.
  if (action !== 'discard' && !(action === 'finish' && lease === undefined)
    && (typeof lease !== 'string' || !uuid.test(lease))) return c.json({ error: 'invalid_request' }, 400)
  const query = action === 'discard'
    ? discard(db, account, id)
    : action === 'claim'
    ? db.prepare('UPDATE lesson_drafts SET lease = ?3, lease_until = unixepoch() + 90 WHERE ' + match + ' AND ' + free)
        .bind(account, id, lease)
    : action === 'release'
    ? db.prepare('UPDATE lesson_drafts SET lease = NULL, lease_until = 0 WHERE ' + match + ' AND lease = ?3')
        .bind(account, id, lease)
    : action === 'finish'
    ? db.prepare('UPDATE lesson_drafts SET content = NULL, lease = NULL, lease_until = 0 WHERE ' + match + ' AND ' + free)
        .bind(account, id, lease ?? null)
    : null
  if (!query) return c.json({ error: 'not_found' }, 404)
  if ((await query.run()).meta.changes === 1) return c.json({ ok: true })
  const exists = await db.prepare('SELECT id FROM lesson_drafts WHERE ' + match).bind(account, id).first()
  return exists ? c.json({ error: 'busy' }, 409) : c.json({ error: 'not_found' }, 404)
})
