import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Miniflare } from 'miniflare'

// A mocked Node fetch accepts redirect modes that workerd can reject after
// the 204. Intercept the outbound request only after it leaves the Worker.
test('the deployed Worker forwards bounded analytics without request or lesson data', { timeout: 10000 }, async t => {
  const origin = 'https://app.glean.ianm.app'
  const { name, compatibility_date, compatibility_flags, main } = JSON.parse(await readFile('infra/app.jsonc', 'utf8'))
  const contents = await readFile(resolve('infra', main), 'utf8')
  const delivered = Promise.withResolvers()
  let ingestionStatus = 200
  const worker = new Miniflare({ workers: [{
    config: {
      name, compatibilityDate: compatibility_date, compatibilityFlags: compatibility_flags,
      manifest: { mainModule: 'index.js', modules: { 'index.js': { type: 'esm', contents } } },
      env: {
        POSTHOG_HOST: { type: 'text', value: 'https://us.i.posthog.com' },
        POSTHOG_PROJECT_TOKEN: { type: 'text', value: 'phc_fixture' },
      },
    },
    dev: { outboundService: { type: 'fetcher', async handler(request) {
      delivered.resolve({ url: request.url, headers: Object.fromEntries(request.headers), text: await request.text() })
      return new Response('', { status: ingestionStatus })
    } } },
  }] })
  t.after(() => worker.dispose())
  const signal = { visit: crypto.randomUUID(), screen: 'import', event: '$exception', stage: 'save', error: 'TypeError', browser: 'Safari' }
  function send(data, from = origin) {
    return worker.dispatchFetch(origin + '/api/events', {
      method: 'POST', body: JSON.stringify({ ...signal, ...data }),
      headers: { Origin: from, Cookie: 'private-session', 'CF-Connecting-IP': '192.0.2.12' },
    })
  }

  assert.equal((await send({ message: 'private-lesson' })).status, 400)
  assert.equal((await send({ frames: [{ file: 'private-image.jpeg', line: 2, column: 3 }] })).status, 400)
  assert.equal((await send({}, 'https://example.org')).status, 403)
  assert.equal((await send({ frames: [{ file: 'index-01234567.js', line: 2, column: 3 }] })).status, 204)
  const capture = await delivered.promise
  assert.equal(capture.url, 'https://us.i.posthog.com/i/v0/e/')
  assert.doesNotMatch(JSON.stringify(capture), /private|192\.0\.2\.12/)
  const body = JSON.parse(capture.text)
  assert.equal(body.distinct_id, signal.visit)
  assert.equal(body.properties.$process_person_profile, false)
  assert.equal(body.properties.$exception_list[0].stacktrace.frames[0].lineno, 2)

  // The client drops its saved checkpoint on acknowledgement. A failed
  // delivery must be retryable, even for multi-gigabyte imports.
  const checkpoint = {
    event: 'immerse_import_interrupted', error: undefined, attempt: 1, operation: 'read', media: 'image',
    files: 9800, file_index: 6201, completed_files: 6200, bytes: 2_300_000_000, source_bytes: 198004,
    lessons: 240, percent: 63, elapsed_ms: 84000, reused: 1200,
  }
  assert.equal((await send({ ...checkpoint, media: 'private-image.jpeg' })).status, 400)
  ingestionStatus = 503
  assert.equal((await send(checkpoint)).status, 503)
  ingestionStatus = 200
  assert.equal((await send(checkpoint)).status, 204)
})
