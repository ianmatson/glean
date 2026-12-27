import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import { BLOCK } from '../../app/src/lib/library-format.ts'
import { signIn } from '../src/accounts.ts'
import { mediaTools, part, stagePart } from '../src/agent-media.ts'
import type { Context, Registry } from '../src/agent-tools.ts'
import { loadLibrary, publishLibrary, readBlock, type Manifest } from '../src/cloud-library.ts'
import { testCloud } from './cloud-fixture.ts'

const origin = 'https://app.glean.ianm.app'
const stamp = { createdAt: 1, updatedAt: 2 }
let cloud: Awaited<ReturnType<typeof testCloud>>
before(async () => { cloud = await testCloud() })
after(async () => cloud?.close())

async function client() {
  const { env } = cloud
  const { account: { id: account } } = await signIn(env.ACCOUNTS, randomUUID() + '@example.org', undefined)
  const fixture: Manifest = {
    version: 1, files: [], rows: {
      languages: [{ ...stamp, id: 'lang', name: 'Example', sample: false }],
      lessons: [{ ...stamp, id: 'lesson', sample: false, languageId: 'lang', title: 'Story', level: 'stories', table: [] }],
      items: [{
        ...stamp, id: 'story', lessonId: 'lesson', order: 0, expression: '', cue: 'Example', note: '',
        image: null, flagged: false, mainClipId: null, right: 0, missed: 0, kind: 'telling',
        lines: [{ id: 'line', text: 'Example', at: 1, checkedAt: 2, marks: [] }],
      }], clips: [],
    },
  }
  await publishLibrary(env, account, 0, fixture)
  const snapshot = () => loadLibrary(env, account)
  const tools = new Map<string, (args: object) => Promise<Record<string, unknown> & { attachment?: Context['attachment'] }>>()
  const register = (write: boolean): Registry['read'] => (name, _description, schema, run) => {
    tools.set(name, async args => {
      const { revision, manifest } = await snapshot()
      const ctx: Context = { manifest, env, account, origin }
      const result = await run(manifest.rows, schema.parse(args), ctx)
      if (write) await publishLibrary(env, account, revision, manifest)
      return { ...result, attachment: ctx.attachment }
    })
  }
  mediaTools({ read: register(false), write: register(true) })
  const call = (name: string, args: object) => tools.get(name)!(args)
  return { account, call, snapshot }
}

test('item and lesson photos have separate identities, explicit replacement, inline results and shared bytes', async () => {
  const { account, call, snapshot } = await client()
  const photo = { type: 'image/jpeg', data: btoa('picture') }
  const item = await call('attach_media', { ...photo, itemId: 'story' })
  const lesson = await call('attach_media', { ...photo, lessonId: 'lesson' })
  const hash = (await snapshot()).manifest.files[0]!.hashes[0]!
  assert.notEqual(item.mediaId, lesson.mediaId)
  const inline = await call('read_media', { mediaId: item.mediaId, inline: true })
  assert.deepEqual(inline.attachment, { type: 'image', mimeType: photo.type, data: photo.data })
  assert.equal(inline.data, undefined)
  await assert.rejects(call('attach_media', { ...photo, itemId: 'story' }), { code: 'invalid_media' })
  const replacement = await call('attach_media', { ...photo, data: btoa('different'), itemId: 'story', replace: true })
  assert.equal((await call('read_media', { itemId: 'story' })).mediaId, replacement.mediaId)
  await assert.rejects(call('read_media', { mediaId: item.mediaId }), { code: 'not_found' })
  assert.equal((await call('read_media', { lessonId: 'lesson', photoIndex: 0 })).data, photo.data)
  await call('remove_media', { lessonId: 'lesson', photoIndex: 0 })
  await assert.rejects(readBlock(cloud.env, account, hash), { code: 'not_found' })
  await call('remove_media', { mediaId: replacement.mediaId })
  const { manifest } = await snapshot()
  assert.deepEqual(manifest.files, [])
  assert.deepEqual(manifest.rows.lessons[0]!.photos, [])
  assert.equal(manifest.rows.items[0]!.image, null)
})

test('recording imports preserve an existing take, selectable preference and transcript after removal', async () => {
  const { call, snapshot } = await client()
  const sound = { itemId: 'story', type: 'audio/wav', seconds: 6.25, data: btoa('sound') }
  const first = await call('attach_media', sound)
  const second = await call('attach_media', { ...sound, data: btoa('later'), prefer: false })
  const { manifest: { rows } } = await snapshot()
  assert.equal(rows.items[0]!.mainClipId, first.clipId)
  assert.equal(rows.clips.length, 2)
  assert.ok(rows.clips.every(clip => clip.seconds === 6.25 && clip.source === 'imported'))
  const audio = await call('read_media', { clipId: first.clipId, inline: true })
  assert.deepEqual(audio.attachment, { type: 'audio', mimeType: sound.type, data: sound.data })
  await call('remove_media', { clipId: first.clipId })
  assert.equal((await snapshot()).manifest.rows.items[0]!.mainClipId, null)
  await call('attach_media', { ...sound, prefer: false })
  assert.equal((await snapshot()).manifest.rows.items[0]!.mainClipId, second.clipId)
  await call('remove_media', { mediaId: second.mediaId })
  const remaining = (await snapshot()).manifest.rows
  assert.equal(remaining.clips.length, 1)
  assert.deepEqual(remaining.items[0]!.lines, rows.items[0]!.lines)
})

test('account-bound staged parts support bounded reads crossing block boundaries', async () => {
  const { call, account, snapshot } = await client()
  const other = await client()
  const file = Buffer.alloc(BLOCK + 11, 253)
  file.write('boundary', BLOCK - 3)
  const full = await stagePart(cloud.env, account, part.parse(file.subarray(0, BLOCK).toString('base64')))
  const last = await stagePart(cloud.env, account, file.subarray(BLOCK).toString('base64'))
  assert.equal((await snapshot()).revision, 1)
  assert.equal(full.size, BLOCK)
  const data = { itemId: 'story', type: 'audio/webm', hashes: [full.hash, last.hash] }
  await assert.rejects(other.call('attach_media', data), { code: 'not_found' })
  await assert.rejects(call('attach_media', { ...data, hashes: [...data.hashes].reverse() }), { code: 'invalid_media' })
  const { mediaId, size } = await call('attach_media', data)
  assert.equal(size, file.length)
  const first = await call('read_media', { mediaId, inline: true })
  assert.equal(first.attachment, undefined)
  assert.equal(first.nextOffset, BLOCK / 4)
  assert.deepEqual(Buffer.from(first.data as string, 'base64'), file.subarray(0, BLOCK / 4))
  const range = await call('read_media', { mediaId, offset: BLOCK - 3, length: 8 })
  assert.equal(range.data, btoa('boundary'))
  const end = await call('read_media', { mediaId, offset: range.nextOffset })
  assert.equal(end.nextOffset, null)
  assert.equal(end.length, 6)
  await assert.rejects(call('read_media', { mediaId, offset: file.length }), { code: 'invalid_media' })
  await assert.rejects(call('read_media', { mediaId, length: BLOCK / 4 + 1 }))
  await assert.rejects(other.call('read_media', { mediaId }), { code: 'not_found' })
})

test('invalid base64, ambiguous targets and unsupported media leave the library unchanged', async () => {
  const { account, call, snapshot } = await client()
  for (const data of ['!!!!', 'AB==', 'abc', ' YWJj', Buffer.alloc(BLOCK + 1).toString('base64')]) {
    await assert.rejects(stagePart(cloud.env, account, data), { code: 'invalid_media' })
  }
  const sound = { type: 'audio/wav', data: btoa('recording') }
  for (const args of [
    sound, { ...sound, lessonId: 'lesson' }, { ...sound, itemId: 'story', lessonId: 'lesson' },
    { ...sound, itemId: 'story', type: 'image/svg+xml' }, { ...sound, itemId: 'story', hashes: ['a'.repeat(64)] },
  ]) await assert.rejects(call('attach_media', args), { code: 'invalid_media' })
  await assert.rejects(call('remove_media', { itemId: 'story', clipId: 'other' }), { code: 'invalid_media' })
  const { revision, manifest } = await snapshot()
  assert.equal(revision, 1)
  manifest.rows.items[0]!.image = { kind: 'asset', path: '/animals/bird.jpg' }
  await publishLibrary(cloud.env, account, revision, manifest)
  const asset = await call('read_media', { itemId: 'story' })
  assert.equal(asset.url, origin + '/animals/bird.jpg')
  assert.equal(asset.type, 'image/jpeg')
  await call('remove_media', { itemId: 'story' })
  assert.equal((await snapshot()).manifest.rows.items[0]!.image, null)
})
