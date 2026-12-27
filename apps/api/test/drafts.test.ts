import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import { signIn } from '../src/accounts.ts'
import type { Env } from '../src/auth.ts'
import { propose, type Proposal } from '../src/drafts.ts'
import api from '../src/index.ts'

const host = 'https://app.glean.ianm.app'
const proposal: Proposal = {
  language: 'Local name', title: 'At the market', level: 'routines',
  entries: [{ cue: 'Choose a fruit', expression: '', note: 'Ask for a demonstration.' }],
}
type Session = Awaited<ReturnType<typeof signIn>>
let owner: Session, other: Session
let env: Env['Bindings'], close: () => Promise<void>

before(async () => {
  const proxy = await getPlatformProxy<Env['Bindings']>({
    configPath: 'wrangler.jsonc', persist: false, remoteBindings: false, envFiles: [],
  })
  close = proxy.dispose
  env = { ...proxy.env, SYNC_LIMIT: { async limit() { return { success: true } } } }
  for (const path of (await readdir('migrations')).filter(path => path.endsWith('.sql')).sort()) {
    const sql = await readFile('migrations/' + path, 'utf8')
    await env.ACCOUNTS.batch(unstable_splitSqlQuery(sql).map(statement => env.ACCOUNTS.prepare(statement)))
  }
})
after(async () => close?.())
beforeEach(async () => {
  const db = env.ACCOUNTS
  await db.prepare('DELETE FROM accounts').run()
  owner = await signIn(db, 'owner@example.org', undefined)
  other = await signIn(db, 'other@example.org', undefined)
})

function browser(path = '', post?: object, user = owner, headers: Record<string, string> = {}) {
  return api.fetch(new Request(host + '/api/drafts' + path, {
    method: post ? 'POST' : 'GET',
    headers: { Cookie: '__Host-glean-session=' + user.token, Origin: host, 'Content-Type': 'application/json',
      'X-Glean-Account': user.account.id, ...headers },
    body: post ? JSON.stringify({ accountId: user.account.id, ...post }) : undefined,
  }), env)
}

async function create() {
  const id = await propose(env.ACCOUNTS, owner.account.id, proposal)
  assert.ok(id)
  return '/' + id
}

test('draft creation is atomic under retries, bounded per account and independent of sync', async () => {
  const db = env.ACCOUNTS
  const [first, second] = await Promise.all([create(), create()])
  assert.equal(first, second)
  const inbox = await (await browser()).json() as { drafts: Record<string, unknown>[] }
  assert.equal(inbox.drafts.length, 1)
  assert.equal(inbox.drafts[0]?.level, 'routines')
  assert.equal(inbox.drafts[0]?.entries, undefined)
  const path = first!
  const row = (await (await browser(path)).json() as { draft: Proposal }).draft
  assert.deepEqual(row.entries, proposal.entries)
  for (let index = 1; index < 25; index++) {
    assert.ok(await propose(db, owner.account.id, { ...proposal, title: String(index) }))
  }
  assert.equal(await propose(db, owner.account.id, { ...proposal, title: 'Too many' }), undefined)
  assert.equal(await create(), path)
  assert.notEqual('/' + await propose(db, other.account.id, proposal), path)
  assert.equal(await db.prepare('SELECT count(*) FROM sync_heads').first('count(*)'), 0)
})

test('a link or stale tab never confers permission, even to list, claim, finish or discard', async () => {
  const path = await create()
  assert.equal((await browser(path, undefined, owner, { Cookie: '' })).status, 401)
  assert.equal((await browser('', undefined, owner, { 'X-Glean-Account': other.account.id })).status, 403)
  assert.equal((await browser(path, undefined, other)).status, 404)
  assert.deepEqual(await (await browser('', undefined, other)).json(), { drafts: [] })
  for (const action of ['/claim', '/release', '/finish', '/discard']) {
    const data = { lease: crypto.randomUUID() }
    assert.equal((await browser(path + action, data, other)).status, 404)
    assert.equal((await browser(path + action, { ...data, accountId: other.account.id })).status, 403)
    assert.equal((await browser(path + action, data, owner, { Origin: 'https://other.example.org' })).status, 403)
    assert.equal((await browser(path + action, data, owner, { 'Content-Type': 'text/plain' })).status, 415)
  }
  assert.equal((await browser(path)).status, 200)
})

test('failed saves release their claim, interrupted ones expire and another device cannot finish early', async () => {
  const path = await create()
  const a = { lease: crypto.randomUUID() }, b = { lease: crypto.randomUUID() }
  const claim = (data: object) => browser(path + '/claim', data)
  assert.equal((await claim({})).status, 400)
  assert.equal((await claim(a)).status, 200)
  assert.equal((await claim(a)).status, 200)
  assert.equal((await claim(b)).status, 409)
  for (const action of ['/release', '/discard', '/finish']) {
    assert.equal((await browser(path + action, b)).status, 409)
  }
  assert.equal((await browser(path + '/release', a)).status, 200)
  assert.equal((await claim(b)).status, 200)
  await env.ACCOUNTS.prepare('UPDATE lesson_drafts SET lease_until = 0').run()
  assert.equal((await claim(a)).status, 200)
  assert.equal((await browser(path + '/finish', b)).status, 409)
  assert.equal((await browser(path + '/finish', a)).status, 200)
  assert.equal((await claim(b)).status, 404)
  assert.equal(await create(), path)
  assert.deepEqual(await (await browser()).json(), { drafts: [] })
  assert.deepEqual(await (await browser(path)).json(), { draft: null })
  assert.equal(await env.ACCOUNTS.prepare('SELECT content FROM lesson_drafts').first('content'), null)
})

test('discard and expiry remove the text. A deliberate resend can start fresh.', async () => {
  const path = await create()
  assert.equal((await browser(path + '/discard', {})).status, 200)
  assert.equal((await browser(path)).status, 404)
  const next = await create()
  assert.notEqual(next, path)
  await env.ACCOUNTS.prepare('UPDATE lesson_drafts SET expires_at = unixepoch()').run()
  assert.equal((await browser(next)).status, 404)
  assert.equal((await browser(next + '/claim', { lease: crypto.randomUUID() })).status, 404)
  assert.deepEqual(await (await browser()).json(), { drafts: [] })
  assert.equal(await env.ACCOUNTS.prepare('SELECT count(*) n FROM lesson_drafts').first('n'), 0)
})

test('the MCP endpoint requires a bearer token regardless of browser session, and checks origin and host', async () => {
  const post = (origin: string, endpoint = host) => api.fetch(new Request(endpoint + '/api/mcp', {
    method: 'POST', headers: { Cookie: '__Host-glean-session=' + owner.token, Origin: origin },
  }), env)
  const required = await post(host)
  assert.equal(required.status, 401)
  assert.match(required.headers.get('www-authenticate')!, /oauth-protected-resource\/api\/mcp/)
  assert.equal((await post('https://other.example.org')).status, 403)
  assert.equal((await post('https://other.example.org', 'https://other.example.org')).status, 403)
  assert.equal((await api.fetch(new Request(host + '/api/mcp'), env)).status, 405)
})
