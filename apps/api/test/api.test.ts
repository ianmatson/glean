import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import api from '../src/index.ts'

test('reports liveness without user or deployment details', async () => {
  const response = await api.request('/api/health')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { service: 'glean', status: 'ok' })
})

test('a missing API route cannot return the single-page app', async () => {
  const response = await api.request('/api/unknown', {
    headers: { Accept: 'text/html', 'Sec-Fetch-Mode': 'navigate' },
  })
  assert.equal(response.status, 404)
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/)
  assert.deepEqual(await response.json(), { error: 'not_found' })
})

test('no upload endpoints are enabled and errors do not echo input', async () => {
  for (const route of ['/api', '/api/recordings', '/api/health']) {
    const request = new Request('https://app.glean.ianm.app' + route, {
      method: 'POST',
      body: 'a private note',
    })
    const response = await api.fetch(request)
    assert.equal(response.status, 404)
    assert.equal(request.bodyUsed, false)
    assert.deepEqual(await response.json(), { error: 'not_found' })
  }
})
