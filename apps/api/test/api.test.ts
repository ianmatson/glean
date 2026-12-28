import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import api from '../src/index.ts'

test('unrecognized writes never consume or echo input', async () => {
  for (const route of ['/api', '/api/recordings', '/api/health']) {
    const request = new Request('https://app.glean.ianm.app' + route, {
      method: 'POST',
      body: 'a private note',
    })
    const response = await api.fetch(request)
    assert.equal(response.status, 404)
    assert.equal(request.bodyUsed, false)
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/)
    assert.deepEqual(await response.json(), { error: 'not_found' })
  }
})
