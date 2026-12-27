import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import { gzipSync, gunzipSync } from 'node:zlib'
import { Hono } from 'hono'
import { BLOCK, checked, LIMITS } from '../../app/src/lib/library-format.ts'
import { reconcile } from '../../app/src/lib/sync-merge.ts'
import { signIn } from '../src/accounts.ts'
import type { Env } from '../src/auth.ts'
import { blockSizes, loadLibrary, publishLibrary, readBlock, stageBlock, type Manifest } from '../src/cloud-library.ts'
import { sync } from '../src/sync.ts'
import { testCloud } from './cloud-fixture.ts'

const syncAPI = new Hono<Env>().route('/api/sync', sync)
const origin = 'https://app.glean.ianm.app'
const device = randomUUID()
const bytes = (text: string) => new TextEncoder().encode(text).buffer
let env: Env['Bindings']
let close: () => Promise<void>
let account: string
let token: string

before(async () => {
  const cloud = await testCloud()
  env = cloud.env
  close = cloud.close
})
after(async () => close?.())
const createAccount = () => signIn(env.ACCOUNTS, randomUUID() + '@example.org', undefined)
beforeEach(async () => {
  const owner = await createAccount()
  account = owner.account.id
  token = owner.token
})

// A second client uses only the existing browser protocol, without calling
// the agent's storage helpers or depending on Svelte or IndexedDB.
function browser(route: string, data?: unknown) {
  const put = Buffer.isBuffer(data)
  return syncAPI.fetch(new Request(origin + '/api/sync/' + route, {
    method: put ? 'PUT' : data === undefined ? 'GET' : 'POST',
    headers: {
      Origin: origin, Cookie: '__Host-glean-session=' + token, 'X-Glean-Account': account,
      'X-Glean-Device': device, 'Content-Type': put ? 'application/octet-stream' : 'application/json',
    },
    body: put ? new Uint8Array(data) : JSON.stringify(data),
  }), env)
}

async function pull() {
  const head = await (await browser('head')).json() as { revision: number; parts: string[]; receipt: string | null }
  const blocks = await Promise.all(head.parts.map(async hash => Buffer.from(await (await browser('blocks/' + hash)).arrayBuffer())))
  const manifest: Manifest = JSON.parse(gunzipSync(Buffer.concat(blocks)).toString())
  return { head, manifest }
}

async function upload(data: Buffer) {
  const hash = createHash('sha256').update(data).digest('hex')
  assert.equal((await browser('blocks/' + hash, data)).status, 204)
  return hash
}

function fixture(name = 'Example'): Manifest {
  const stamp = { createdAt: 1, updatedAt: 2 }
  return {
    version: 1,
    rows: {
      languages: [{ ...stamp, id: 'lang', sample: false, name }],
      lessons: [{ ...stamp, id: 'story', sample: false, languageId: 'lang', title: 'At home', level: 'stories', table: ['word'] }],
      items: [{
        ...stamp, id: 'word', lessonId: 'story', order: 0, cue: 'Tree', note: 'Outside', expression: 'Árbol',
        image: null, flagged: true, mainClipId: null, right: 1, missed: 0, checked: { text: 'Árbol', at: 2 },
        lines: [{ id: 'line', at: 1, text: 'Árbol', checkedAt: 2, marks: [{ id: 'mark', from: 0, to: 5 }] }],
        recall: [{ id: 'attempt', at: 3, revision: '0000000000000001', direction: 'say', grade: 'good', due: 4, stability: 2, difficulty: 4, state: 2 }],
      }],
      clips: [],
    },
    files: [],
  }
}

test('browser → agent → browser preserves media, transcripts, checks, recall and the browser receipt', async () => {
  const sound = Buffer.from('test recording')
  const media = await upload(sound)
  const manifest = fixture()
  manifest.files.push({ id: 'audio', type: 'audio/wav', size: sound.length, hashes: [media] })
  manifest.rows.clips.push({
    id: 'clip', itemId: 'word', media: { kind: 'blob', id: 'audio' }, seconds: 1,
    source: 'recorded', createdAt: 2, updatedAt: 2,
  })
  manifest.rows.items[0]!.mainClipId = 'clip'
  const gz = gzipSync(JSON.stringify(manifest))
  const parts = [await upload(gz.subarray(0, 30)), await upload(gz.subarray(30))]
  const write = randomUUID()
  assert.equal((await browser('commit', { revision: 0, parts, write, media: [media] })).status, 200)
  const snapshot = await loadLibrary(env, account)
  assert.deepEqual(snapshot, { revision: 1, manifest })
  snapshot.manifest.rows.items[0]!.note = 'Near the door'
  assert.equal(await publishLibrary(env, account, snapshot.revision, snapshot.manifest), 2)
  const { head, manifest: updated } = await pull()
  assert.equal(head.revision, 2)
  assert.equal(head.receipt, write)
  manifest.rows.items[0]!.note = 'Near the door'
  assert.deepEqual(updated, manifest)
  assert.deepEqual(checked(updated), manifest)
  assert.deepEqual(Buffer.from(await readBlock(env, account, media)), sound)
  assert.equal((await browser('commit', { revision: 1, parts, write: randomUUID(), media: [media] })).status, 409)
  assert.deepEqual(await loadLibrary(env, account), { revision: 2, manifest })
})

test('agent deletes merge with unrelated offline edits but preserve a conflicting learner edit', async () => {
  const before = fixture()
  const hash = await stageBlock(env, account, bytes('pic'))
  before.files.push({ id: 'photo', type: 'image/jpeg', size: 3, hashes: [hash] })
  before.rows.items[0]!.image = { kind: 'blob', id: 'photo' }
  before.rows.items.push({ ...before.rows.items[0]!, id: 'another', order: 1, image: null })
  before.rows.lessons[0]!.table.push('another')
  await publishLibrary(env, account, 0, before)
  const base = checked((await pull()).manifest)
  assert.deepEqual(base.rows.items.map(item => item.id), ['another', 'word'])
  assert.deepEqual(base.rows.lessons[0]!.table, ['word', 'another'])

  const agent = await loadLibrary(env, account)
  agent.manifest.files = []
  agent.manifest.rows.items = agent.manifest.rows.items.filter(item => item.id !== 'word')
  agent.manifest.rows.lessons[0]!.table = ['another']
  await publishLibrary(env, account, agent.revision, agent.manifest)
  const after = checked((await pull()).manifest)
  await assert.rejects(readBlock(env, account, hash), { code: 'not_found' })

  const offline = structuredClone(base.rows)
  offline.items[0]!.note = 'Edit to another card'
  const merged = reconcile(base.rows, offline, after.rows)
  assert.equal(merged.conflicts, 0)
  assert.deepEqual(merged.rows.items, [offline.items[0]])
  assert.deepEqual(merged.rows.lessons[0]!.table, ['another'])
  assert.deepEqual(checked({ ...after, rows: merged.rows }).rows, merged.rows)

  offline.items[1]!.note = 'Edit to the deleted card'
  const conflict = reconcile(base.rows, offline, after.rows)
  assert.equal(conflict.conflicts, 1)
  assert.deepEqual(conflict.rows.items.find(item => item.id === 'word'), offline.items[1])
  assert.equal(conflict.rows.lessons.length, 2)
})

test('only one concurrent edit wins, and a stale retry leaves the winning revision intact', async () => {
  const empty = { version: 1, files: [], rows: { languages: [], lessons: [], items: [], clips: [] } }
  assert.deepEqual(await loadLibrary(env, account), { revision: 0, manifest: empty })
  const edits = [fixture('First'), fixture('Second')]
  const results = await Promise.allSettled(edits.map(edit => publishLibrary(env, account, 0, edit)))
  const winner = results.findIndex(r => r.status === 'fulfilled')
  assert.ok(winner >= 0)
  const other = results[1 - winner]!
  assert.equal(other.status, 'rejected')
  assert.equal(other.reason.code, 'conflict')
  await assert.rejects(publishLibrary(env, account, 0, fixture('Too late')), { code: 'conflict' })
  assert.deepEqual(await loadLibrary(env, account), { revision: 1, manifest: edits[winner] })
})

test('an attachment requires the right account, block boundaries, and digest', async () => {
  const other = (await createAccount()).account.id
  const hash = await stageBlock(env, account, bytes('example'))
  const second = await stageBlock(env, account, bytes('ab'))
  assert.equal(await stageBlock(env, account, bytes('example')), hash)
  assert.deepEqual(await blockSizes(env, account, [second, hash, second]), [2, 7, 2])
  const many = Array.from({ length: 24_000 }, (_, i) => i % 2 ? hash : second)
  assert.deepEqual(await blockSizes(env, account, many), many.map(h => h === hash ? 7 : 2))
  assert.equal((await loadLibrary(env, account)).revision, 0)
  await assert.rejects(stageBlock(env, account, new ArrayBuffer(BLOCK + 1)), { code: 'invalid_size' })
  await assert.rejects(readBlock(env, other, hash), { code: 'not_found' })
  await assert.rejects(blockSizes(env, other, [hash]), { code: 'not_found' })
  const manifest = fixture()
  manifest.rows.items[0]!.image = { kind: 'blob', id: 'pic' }
  const file = { id: 'pic', type: 'image/png', size: 6, hashes: [hash] }
  manifest.files.push(file)
  await assert.rejects(publishLibrary(env, account, 0, manifest), { code: 'invalid_media' })
  file.size = 7
  await assert.rejects(publishLibrary(env, other, 0, manifest), { code: 'not_found' })
  assert.equal(await publishLibrary(env, account, 0, manifest), 1)
  assert.equal((await loadLibrary(env, other)).revision, 0)
  const key = await env.ACCOUNTS.prepare('SELECT object_key FROM sync_blocks WHERE account_id = ? AND hash = ?')
    .bind(account, hash).first<string>('object_key')
  await env.LIBRARY.put(key!, bytes('changed'))
  await assert.rejects(readBlock(env, account, hash), { code: 'hash_mismatch' })
  const head = (await pull()).head
  const index = await env.ACCOUNTS.prepare('SELECT object_key FROM sync_blocks WHERE account_id = ? AND hash = ?')
    .bind(account, head.parts[0]!).first<string>('object_key')
  await env.LIBRARY.put(index!, bytes('damaged'))
  await assert.rejects(loadLibrary(env, account), { code: 'hash_mismatch' })
})

test('retrying a staged upload renews its lease without expiring an already published block', async () => {
  const data = bytes('picture')
  const digest = await stageBlock(env, account, data)
  const db = env.ACCOUNTS
  await db.prepare('UPDATE sync_blocks SET expires = 0 WHERE account_id = ?').bind(account).run()
  assert.equal(await stageBlock(env, account, data), digest)
  assert.equal((await loadLibrary(env, account)).revision, 0)
  assert.deepEqual(await blockSizes(env, account, [digest]), [data.byteLength])
  const manifest = fixture()
  manifest.files.push({ id: 'image', type: 'image/png', size: data.byteLength, hashes: [digest] })
  manifest.rows.items[0]!.image = { kind: 'blob', id: 'image' }
  await publishLibrary(env, account, 0, manifest)
  assert.equal(await stageBlock(env, account, data), digest)
  assert.deepEqual(await db.prepare('SELECT expires FROM sync_blocks WHERE account_id = ? AND hash = ?')
    .bind(account, digest).first(), { expires: null })
})

test('adding a multipart file preserves a shorter file later in key order', async () => {
  const full = await stageBlock(env, account, new ArrayBuffer(BLOCK))
  const tail = await stageBlock(env, account, bytes('tail'))
  const manifest = fixture()
  manifest.files.push({ id: 'z', type: 'image/png', size: 4, hashes: [tail] })
  manifest.rows.items[0]!.image = { kind: 'blob', id: 'z' }
  const sound = { id: 'a', type: 'audio/wav', size: BLOCK + 4, hashes: [tail, full] }
  manifest.files.push(sound)
  manifest.rows.clips.push({
    id: 'clip', itemId: 'word', media: { kind: 'blob', id: 'a' }, seconds: null,
    source: 'imported', createdAt: 2, updatedAt: 2,
  })
  await assert.rejects(publishLibrary(env, account, 0, manifest), { code: 'invalid_media' })
  sound.hashes.reverse()
  await publishLibrary(env, account, 0, manifest)
  assert.deepEqual((await loadLibrary(env, account)).manifest, checked(manifest))
})

test('a newer nested field or malformed graph cannot be silently rewritten as an older library', async () => {
  const valid = fixture()
  const newer = fixture()
  Object.assign(newer.rows.items[0]!.lines![0]!.marks[0]!, { newField: 'keep this' })
  await assert.rejects(publishLibrary(env, account, 0, newer), { code: 'unsupported_manifest' })
  const bad = fixture()
  bad.rows.items[0]!.mainClipId = 'missing'
  await assert.rejects(publishLibrary(env, account, 0, bad), { code: 'invalid_manifest' })
  const cases = [
    [gzipSync(JSON.stringify(newer)), 'unsupported_manifest'],
    [gzipSync(JSON.stringify({ ...valid, version: 2 })), 'unsupported_manifest'],
    [gzipSync(JSON.stringify(bad)), 'invalid_manifest'],
    [Buffer.from('not gzip'), 'invalid_manifest'],
    [gzipSync(Buffer.alloc(LIMITS.library + 1, 32)), 'too_large'],
  ] as const
  for (const [revision, [data, code]] of cases.entries()) {
    const parts = [await upload(data)]
    assert.equal((await browser('commit', { revision, parts, write: randomUUID(), media: [] })).status, 200)
    await assert.rejects(loadLibrary(env, account), { code })
  }
})
