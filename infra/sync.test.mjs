import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { isolatedApp } from './local-app.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const cookie = res => res.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')

async function signIn(worker, email) {
  const requested = await worker.call('code', '', { email })
  assert.equal(requested.status, 200)
  const response = await worker.call('verify', cookie(requested), { email, code: await worker.code() })
  assert.equal(response.status, 200)
  const { account } = await response.json()
  return { Cookie: cookie(response), 'X-Glean-Account': account.id, 'X-Glean-Device': randomUUID() }
}

test('compiled Worker synchronizes private blocks and resolves simultaneous writes with device receipts', async t => {
  const worker = await isolatedApp(t)
  const first = await signIn(worker, 'first@example.org')
  const second = { ...first, 'X-Glean-Device': randomUUID() }
  const stranger = await signIn(worker, 'other@example.org')
  const bytes = gzipSync('synthetic lesson')
  const metadata = digest(bytes)
  const clip = Buffer.alloc(4 * 1024 * 1024, 21)
  const media = digest(clip)

  async function call(who, route, data, expected = 200) {
    const upload = Buffer.isBuffer(data)
    const method = upload ? 'PUT' : data === undefined ? 'GET' : 'POST'
    const response = await fetch(new URL('/api/sync/' + route, worker.url), {
      method, redirect: 'error',
      headers: {
        Origin: worker.url.origin,
        'Content-Type': upload ? 'application/octet-stream' : 'application/json',
        ...who,
      },
      body: upload ? data : JSON.stringify(data),
    })
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    if (expected) assert.equal(response.status, expected, method + ' ' + route + ' returned ' + response.status)
    return response
  }

  const empty = { revision: 0, parts: [], receipt: null }
  const head = async who => (await call(who, 'head')).json()
  const missing = async who => (await call(who, 'missing', { hashes: [media, metadata] })).json()
  const save = () => ({ revision: 0, parts: [metadata], media: [media], write: randomUUID() })
  assert.deepEqual(await head(first), empty)
  assert.deepEqual(await missing(first), { missing: [media, metadata] })
  await call({}, 'head', undefined, 401)
  await call({ ...first, 'X-Glean-Account': '' }, 'head', undefined, 403)
  await call({ ...first, 'X-Glean-Device': '' }, 'head', undefined, 400)
  await call({ ...first, Cookie: stranger.Cookie }, 'blocks/' + metadata, bytes, 403)
  await call({ ...first, Origin: 'https://glean.ianm.app' }, 'blocks/' + metadata, bytes, 403)
  await call({ ...first, 'Sec-Fetch-Site': 'cross-site' }, 'head', undefined, 403)
  await call({ ...first, 'Content-Type': 'text/plain' }, 'commit', save(), 415)
  await call({ ...first, Origin: '' }, 'commit', save(), 403)
  await call(first, 'blocks/bad', bytes, 400)
  await call(first, 'blocks/' + metadata, Buffer.from('altered'), 400)
  await call(first, 'blocks/' + metadata, Buffer.alloc(0), 413)
  await call(first, 'blocks/' + metadata, Buffer.alloc(clip.length + 1), 413)
  await call(first, 'commit', save(), 409)
  await call(first, 'blocks/' + metadata, bytes, 204)
  await call(first, 'commit', save(), 409)
  assert.deepEqual(await head(first), empty)
  assert.deepEqual(await missing(first), { missing: [media] })
  await call(first, 'blocks/' + media, clip, 204)
  await call(second, 'blocks/' + media, clip, 204)
  assert.deepEqual(await missing(second), { missing: [] })

  const writes = [save(), save()]
  const responses = await Promise.all([first, second].map((device, i) => call(device, 'commit', writes[i], 0)))
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 409])
  const index = responses.findIndex(response => response.status === 200)
  const winner = [first, second][index]
  const loser = [second, first][index]
  assert.deepEqual(await responses[index].json(), { revision: 1 })
  assert.deepEqual(await head(winner), { revision: 1, parts: [metadata], receipt: writes[index].write })
  assert.deepEqual(await head(loser), { revision: 1, parts: [metadata], receipt: null })
  const block = await call(loser, 'blocks/' + media)
  assert.equal(block.headers.get('content-type'), 'application/octet-stream')
  assert.equal(digest(Buffer.from(await block.arrayBuffer())), media)
  assert.deepEqual(await head(stranger), empty)
  assert.deepEqual(await missing(stranger), { missing: [media, metadata] })
  await call(stranger, 'blocks/' + media, undefined, 404)
  await call(stranger, 'commit', save(), 409)
  await call(stranger, 'blocks/' + media, clip, 204)
  const next = { ...save(), revision: 1, media: [] }
  await call(loser, 'commit', { ...next, media: ['0'.repeat(64)] }, 409)
  assert.deepEqual(await missing(first), { missing: [] })
  await call(loser, 'commit', next)
  assert.deepEqual(await head(winner), { revision: 2, parts: [metadata], receipt: writes[index].write })
  assert.deepEqual(await head(loser), { revision: 2, parts: [metadata], receipt: next.write })
  await call(winner, 'blocks/' + media, undefined, 404)
  assert.deepEqual(await missing(stranger), { missing: [metadata] })
  await call(winner, 'commit', writes[index], 409)
  await worker.call('logout', first.Cookie, { accountId: first['X-Glean-Account'] })
  await call(first, 'blocks/' + metadata, undefined, 401)
  await call(first, 'commit', next, 401)
})
