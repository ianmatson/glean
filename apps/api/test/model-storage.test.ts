import assert from 'node:assert/strict'
import { test } from 'node:test'
import { modelObjectKey, modelUsage } from '../src/model-storage.ts'
import { signIn } from '../src/accounts.ts'
import { publishLibrary, loadMeasuredLibrary } from '../src/cloud-library.ts'
import { testCloud } from './cloud-fixture.ts'

test('model inventory follows actual private objects independently of learner storage and sync revisions', async t => {
  const { env, close } = await testCloud()
  t.after(close)
  const { account: { id } } = await signIn(env.ACCOUNTS, 'test@example.org', undefined)
  const bucket = env.LIBRARY
  await publishLibrary(env, id, 0, {
    version: 1, rows: { languages: [], lessons: [], clips: [], items: [] }, files: [],
  })
  const before = await loadMeasuredLibrary(env, id)
  assert.ok(before.used > 0)
  assert.equal((await modelUsage(bucket, id)).totalBytes, 0)
  const feature = modelObjectKey(id, 'embedding', 'first')
  await bucket.put(feature, new Uint8Array(15))
  await bucket.put(modelObjectKey(id, 'checkpoint', 'model'), new Uint8Array(25))
  await bucket.put(modelObjectKey(id, 'intermediate', 'temp'), new Uint8Array(30))
  await bucket.put(modelObjectKey(id + '2', 'embedding', 'first'), new Uint8Array(40))
  await bucket.put(feature, new Uint8Array(20))
  const single = { list: (options: Parameters<typeof bucket.list>[0]) => bucket.list({ ...options, limit: 1 }) }
  assert.deepEqual(await modelUsage(single, id), {
    totalBytes: 75, bytes: { embedding: 20, checkpoint: 25, intermediate: 30 },
  })
  await bucket.delete(feature)
  assert.equal((await modelUsage(bucket, id)).totalBytes, 55)
  assert.deepEqual(await loadMeasuredLibrary(env, id), before)
  assert.throws(() => modelObjectKey('../outside', 'embedding', 'a'))
  assert.throws(() => modelObjectKey(id, 'intermediate', '../file'))
})
