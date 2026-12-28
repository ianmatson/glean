import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { ExecutionContext } from 'hono'
import type { Env } from '../src/auth.ts'
import api from '../src/index.ts'

test('the Worker forwards only bounded analytics and never the original request or unreviewed error fields', async t => {
  const origin = 'https://app.glean.ianm.app'
  const waits: Promise<unknown>[] = []
  const ctx: ExecutionContext = { waitUntil: promise => { waits.push(promise) }, passThroughOnException() {}, props: {} }
  const env = { POSTHOG_HOST: 'https://us.i.posthog.com', POSTHOG_PROJECT_TOKEN: 'phc_fixture' } as Env['Bindings']
  const capture = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 200 }))
  const signal = { visit: crypto.randomUUID(), screen: 'import', event: '$exception', stage: 'save', error: 'TypeError', browser: 'Safari' }
  function send(data: object, from = origin) {
    return api.fetch(new Request(origin + '/api/events', {
      method: 'POST', body: JSON.stringify({ ...signal, ...data }),
      headers: { Origin: from, Cookie: 'private-session', 'CF-Connecting-IP': '192.0.2.12' },
    }), env, ctx)
  }

  assert.equal((await send({ message: 'private-lesson' })).status, 400)
  assert.equal((await send({ frames: [{ file: 'private-image.jpeg', line: 2, column: 3 }] })).status, 400)
  assert.equal((await send({}, 'https://example.org')).status, 403)
  assert.equal((await send({ frames: [{ file: 'index-01234567.js', line: 2, column: 3 }] })).status, 204)
  await Promise.all(waits)
  assert.equal(capture.mock.calls.length, 1)
  const [url, init] = capture.mock.calls[0]!.arguments
  assert.equal(url, 'https://us.i.posthog.com/i/v0/e/')
  assert.doesNotMatch(JSON.stringify(init), /private|192\.0\.2\.12/)
  const body = JSON.parse(String(init?.body))
  assert.equal(body.distinct_id, signal.visit)
  assert.equal(body.properties.$process_person_profile, false)
  assert.equal(body.properties.$exception_list[0].stacktrace.frames[0].lineno, 2)
})
