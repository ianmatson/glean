import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import { signIn } from '../src/accounts.ts'
import type { Env } from '../src/auth.ts'
import api from '../src/index.ts'

const origin = 'https://app.glean.ianm.app'
const fixture = Buffer.from('example')
const digest = createHash('sha256').update(fixture).digest('hex')
const block = 'blocks/' + digest
const device = randomUUID()
const save = () => ({ revision: 0, parts: [digest], media: [] as string[], write: randomUUID() })
const indexHash = (i: number) => i.toString(16).padStart(64, '0')
let env: Env['Bindings']
let close: () => Promise<void>
let account: string
let token: string

before(async () => {
  const proxy = await getPlatformProxy<Env['Bindings']>({
    configPath: 'wrangler.jsonc', remoteBindings: false, persist: false, envFiles: [],
  })
  close = proxy.dispose
  env = { ...proxy.env, SYNC_LIMIT: { async limit() { return { success: true } } } }
  const db = env.ACCOUNTS
  for (const file of (await readdir('migrations')).filter(name => name.endsWith('.sql')).sort()) {
    const sql = await readFile('migrations/' + file, 'utf8')
    await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)))
  }
})
after(async () => close?.())
beforeEach(async () => {
  const owner = await signIn(env.ACCOUNTS, randomUUID() + '@example.org', undefined)
  account = owner.account.id
  token = owner.token
})

function call(route: string, data?: unknown, bindings: Partial<Env['Bindings']> = {}) {
  const put = Buffer.isBuffer(data)
  return api.fetch(new Request(origin + '/api/sync/' + route, {
    method: put ? 'PUT' : data === undefined ? 'GET' : 'POST',
    headers: {
      Origin: origin, Cookie: '__Host-glean-session=' + token, 'X-Glean-Account': account,
      'X-Glean-Device': device, 'Content-Type': put ? 'application/octet-stream' : 'application/json',
    },
    body: put ? new Uint8Array(data) : JSON.stringify(data),
  }), { ...env, ...bindings })
}

function state() {
  return env.ACCOUNTS.prepare('SELECT revision, pending, reserved_bytes, block_count FROM sync_heads WHERE account_id = ?')
    .bind(account).first()
}

// Exercise the rejection in-process. Over HTTP an early 413 can close
// the socket while the sender is still writing the oversized request.
test('rejects oversized uploads with or without a declared size before reserving storage', async () => {
  const data = Buffer.alloc(4 * 1024 * 1024 + 1)
  for (const declared of [true, false]) {
    const result = await api.fetch(new Request(origin + '/api/sync/' + block, {
      method: 'PUT',
      headers: {
        Origin: origin, Cookie: '__Host-glean-session=' + token, 'X-Glean-Account': account,
        'X-Glean-Device': device, 'Content-Type': 'application/octet-stream',
        ...(declared && { 'Content-Length': String(data.byteLength) }),
      },
      body: data,
    }), env)
    assert.equal(result.status, 413)
    assert.deepEqual(await result.json(), { error: 'too_large' })
    assert.equal(await state(), null)
  }
})

test('rejects malformed commits and throttles before attempting storage', async () => {
  const failure = await call(block, fixture, { SYNC_LIMIT: { async limit() { return { success: false } } } })
  assert.equal(failure.status, 429)
  assert.equal(failure.headers.get('retry-after'), '60')
  for (const invalid of [
    { revision: -1 }, { revision: 1.1 }, { write: 'x' }, { parts: [] }, { parts: [null] }, { parts: Array(9).fill(digest) },
    { media: null }, { media: ['a'] }, { media: Array(24_001).fill(digest) },
  ]) {
    assert.equal((await call('commit', { ...save(), ...invalid })).status, 400)
  }
  assert.equal((await call('missing', { hashes: Array(513).fill(digest) })).status, 400)
  assert.equal(await state(), null)
})

test('the usage headers track only committed blocks of this account across retries, replacement and cleanup', async () => {
  async function check(route: string, used: number, data?: unknown, overrides?: Partial<Env['Bindings']>) {
    const response = await call(route, data, overrides)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('X-Glean-Used-Bytes'), String(used))
    assert.equal(response.headers.get('X-Glean-Limit-Bytes'), String(5 * 1024 ** 3))
  }
  await check('head', 0)
  const other = Buffer.from('replacement')
  const hash = createHash('sha256').update(other).digest('hex')
  await call(block, fixture)
  await call('blocks/' + hash, other)
  await check('head', 0) // Staged, including a part that will not be published yet.
  await check('commit', fixture.length, { ...save(), media: [digest, digest] })
  await check('head', fixture.length)
  const failedDelete = { async delete() { throw new Error('temporary') } } as unknown as Env['Bindings']['LIBRARY']
  await check('commit', other.length, { ...save(), revision: 1, parts: [hash] }, { LIBRARY: failedDelete })
  assert.equal((await state())?.reserved_bytes, fixture.length + other.length)
  await check('head', other.length)

  const second = await signIn(env.ACCOUNTS, randomUUID() + '@example.org', undefined)
  account = second.account.id
  token = second.token
  await check('head', 0)
  await call(block, fixture)
  await check('commit', fixture.length, save())
  await check('head', fixture.length)
})

test('two in-flight uploads of the same bytes leave one readable object, even after a retry', async () => {
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const keys: string[] = []
  const library = {
    async put(key, bytes, options) {
      keys.push(key)
      if (keys.length === 2) release()
      await gate
      return env.LIBRARY.put(key, bytes, options)
    },
    delete: (key: string | string[]) => env.LIBRARY.delete(key),
  } as Env['Bindings']['LIBRARY']
  const uploads = await Promise.all([call(block, fixture, { LIBRARY: library }), call(block, fixture, { LIBRARY: library })])
  assert.deepEqual(uploads.map(res => res.status), [204, 204])
  assert.equal((await call(block, fixture, { LIBRARY: library })).status, 204)
  assert.equal(keys.length, 2)
  const objects = await Promise.all(keys.map(key => env.LIBRARY.head(key)))
  assert.equal(objects.filter(Boolean).length, 1)
  assert.deepEqual(await state(), { revision: 0, pending: null, reserved_bytes: fixture.length, block_count: 1 })
  assert.equal((await call('commit', save())).status, 200)
  assert.equal(await (await call(block)).text(), fixture.toString())
})

test('interrupted uploads never become visible and expired reservations are reclaimed on reconnect', async () => {
  let key = ''
  const failing = {
    async put(name: string) {
      key = name
      await env.LIBRARY.put(key, fixture)
      throw new Error('private information')
    },
  } as unknown as Env['Bindings']['LIBRARY']
  const response = await call(block, fixture, { LIBRARY: failing })
  assert.equal(response.status, 503)
  assert.deepEqual(await response.json(), { error: 'unavailable' })
  assert.equal((await call('commit', save())).status, 409)
  assert.equal((await call(block)).status, 404)
  assert.deepEqual(await (await call('missing', { hashes: [digest] })).json(), { missing: [digest] })
  assert.ok(await env.LIBRARY.head(key))
  assert.equal((await call(block, fixture)).status, 204)
  assert.equal((await call('commit', save())).status, 200)
  await env.ACCOUNTS.prepare('UPDATE sync_blocks SET expires = 0 WHERE object_key = ?').bind(key).run()
  assert.equal((await call('head')).status, 200)
  assert.equal(await env.LIBRARY.head(key), null)
  assert.equal(await (await call(block)).text(), fixture.toString())
  assert.deepEqual(await state(), { revision: 1, pending: null, reserved_bytes: fixture.length, block_count: 1 })
})

test('retiring an old revision cannot delete the same content restored under a fresh key', async () => {
  await call(block, fixture)
  const first = save()
  await call('commit', first)
  const other = Buffer.from('another example')
  const hash = createHash('sha256').update(other).digest('hex')
  await call('blocks/' + hash, other)
  const failedDelete = { async delete() { throw new Error('temporary') } } as unknown as Env['Bindings']['LIBRARY']
  assert.equal((await call('commit', { ...save(), revision: 1, parts: [hash] }, { LIBRARY: failedDelete })).status, 200)
  assert.equal((await call(block)).status, 404)
  assert.equal((await call(block, fixture)).status, 204)
  await env.ACCOUNTS.prepare("UPDATE sync_blocks SET expires = 0 WHERE account_id = ? AND phase = 'retired'").bind(account).run()
  assert.equal((await call('commit', { ...save(), revision: 2 })).status, 200)
  assert.deepEqual(await state(), { revision: 3, pending: null, reserved_bytes: fixture.length, block_count: 1 })
  assert.equal(await (await call(block)).text(), fixture.toString())
})

// Seed only D1's inventory, without manufacturing gigabytes of synthetic R2 data.
async function inventory(total: number, bytes: number) {
  await env.ACCOUNTS.prepare(`
    WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < ?1)
    INSERT INTO sync_blocks(object_key, account_id, hash, bytes, phase, expires)
    SELECT hex(randomblob(16)), ?2, printf('%064x', n), ?3, 'ready', unixepoch() + 86400 FROM seq
  `).bind(total, account, bytes).run()
}

test('staging and live quotas are independent and failed commits cannot change the head or receipt', async () => {
  const first = save()
  await call(block, fixture)
  await call('commit', first)
  const size = 4 * 1024 * 1024
  await inventory(1407, size)
  const media = Array.from({ length: 1280 }, (_, i) => indexHash(i + 1))
  const candidate = { ...save(), revision: 1, media }
  assert.equal((await call('commit', candidate)).status, 507)
  assert.deepEqual(await (await call('head')).json(), { revision: 1, parts: [digest], receipt: first.write })
  assert.deepEqual(await state(), { revision: 1, pending: null, reserved_bytes: 1407 * size + fixture.length, block_count: 1408 })
  const tooBig = Buffer.alloc(size)
  assert.equal((await call('blocks/' + createHash('sha256').update(tooBig).digest('hex'), tooBig)).status, 507)
  assert.equal((await call(block, fixture)).status, 204)
  const before = await call('head')
  assert.equal(before.headers.get('X-Glean-Used-Bytes'), String(fixture.length))
  candidate.media.pop()
  const saved = await call('commit', candidate)
  assert.equal(saved.status, 200)
  assert.equal(saved.headers.get('X-Glean-Used-Bytes'), String(fixture.length + 1279 * size))
})

test('maximum-size inventory fits D1 and saving again touches no unchanged block', async () => {
  await call(block, fixture)
  await inventory(24_000, 1)
  const media = Array.from({ length: 24_000 }, (_, i) => indexHash(i + 1))
  const parts = Array(8).fill(digest)
  assert.equal((await call('commit', { ...save(), parts, media })).status, 200)
  assert.deepEqual(await state(), { revision: 1, pending: null, reserved_bytes: 24_000 + fixture.length, block_count: 24_001 })
  await env.ACCOUNTS.prepare(`
    CREATE TRIGGER forbid_rewrites BEFORE UPDATE ON sync_blocks
    BEGIN SELECT RAISE(ABORT, 'unchanged block'); END
  `).run()
  try {
    const result = await call('commit', { ...save(), revision: 1, parts, media })
    assert.equal(result.status, 200)
    assert.deepEqual(await result.json(), { revision: 2 })
  } finally {
    await env.ACCOUNTS.prepare('DROP TRIGGER forbid_rewrites').run()
  }
})

test('an interrupted D1 transaction restores the previous head, block set and receipt together', async () => {
  const first = save()
  await call(block, fixture)
  await call('commit', first)
  const next = Buffer.from('second version')
  const tag = createHash('sha256').update(next).digest('hex')
  const update = { ...save(), revision: 1, parts: [tag] }
  await call('blocks/' + tag, next)
  const db = env.ACCOUNTS
  await db.prepare(`
    CREATE TRIGGER abort_publish BEFORE UPDATE OF revision ON sync_heads
    BEGIN SELECT RAISE(ABORT, 'failure during publish'); END
  `).run()
  try {
    assert.equal((await call('commit', update)).status, 503)
    assert.deepEqual(await (await call('head')).json(), { revision: 1, parts: [digest], receipt: first.write })
    assert.deepEqual(await state(), { revision: 1, pending: null, reserved_bytes: fixture.length + next.length, block_count: 2 })
    assert.equal(await (await call(block)).text(), fixture.toString())
  } finally {
    await db.prepare('DROP TRIGGER abort_publish').run()
  }
  assert.equal((await call('commit', update)).status, 200)
  assert.equal((await call(block)).status, 404)
  assert.deepEqual(await state(), { revision: 2, pending: null, reserved_bytes: next.length, block_count: 1 })
})
