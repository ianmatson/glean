import { strict as assert } from 'node:assert'
import { readFile, readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { unstable_startWorker as startWorker } from 'wrangler'

// Launch the real production bundles on loopback, without touching public DNS.
async function localWorker(t, workspace, hostname) {
  const config = 'infra/' + workspace + '.jsonc'
  const { routes, workers_dev, preview_urls } = JSON.parse(await readFile(config, 'utf8'))
  assert.deepEqual(routes, [{ pattern: hostname, custom_domain: true }])
  assert.equal(workers_dev, false)
  assert.equal(preview_urls, false)
  const worker = await startWorker({
    config,
    sendMetrics: false,
    dev: {
      server: { hostname: '127.0.0.1', port: 0 },
      remote: false, inspector: false, watch: false, persist: false, logLevel: 'error',
    },
  })
  t.after(() => worker.dispose())
  const origin = await worker.url
  const get = (path, init) => worker.fetch(new URL(path, origin).href, init)
  const root = await get('/')
  assert.equal(root.status, 200)
  assert.equal(root.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(root.headers.get('x-content-type-options'), 'nosniff')
  const permissions = root.headers.get('permissions-policy')?.split(',').map((rule) => rule.trim())
  const microphone = workspace === 'app' ? 'microphone=(self)' : 'microphone=()'
  assert.ok(permissions?.includes(microphone), hostname + ' must set ' + microphone)
  const expected = await readFile('apps/' + workspace + '/dist/index.html', 'utf8')
  assert.ok(await root.text() === expected, hostname + ' must serve ' + workspace)
  return get
}

test('the marketing site does not serve the app, API or recordings', async (t) => {
  const get = await localWorker(t, 'marketing', 'glean.ianm.app')
  const home = await (await get('/')).text()
  assert.match(home, /href="https:\/\/app\.glean\.ianm\.app[/?#"]/, 'the published site must link to the app')
  for (const path of ['/api/health', '/sw.js', '/animals/cat.wav']) {
    const response = await get(path)
    assert.equal(response.status, 404, path)
    await response.body?.cancel()
  }
})

test('app navigation fallback leaves the API and static files intact', async (t) => {
  const get = await localWorker(t, 'app', 'app.glean.ianm.app')
  const health = await get('/api/health')
  assert.equal(health.status, 200)
  assert.equal(health.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await health.json(), { service: 'glean', status: 'ok' })

  const upload = await get('/api/recordings', { method: 'POST', body: 'an example' })
  assert.equal(upload.status, 404)
  assert.deepEqual(await upload.json(), { error: 'not_found' })

  const headers = { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' }
  const page = await get('/lessons/example', { headers })
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type'), /^text\/html/)
  await page.body?.cancel()
  for (const path of ['/api', '/api/missing']) {
    const response = await get(path, { headers })
    assert.equal(response.status, 404, path)
    assert.deepEqual(await response.json(), { error: 'not_found' })
  }
  await t.test('the offline shell, sample media and credits are packaged together', async () => {
    const sw = await get('/sw.js')
    assert.equal(sw.status, 200)
    assert.equal(sw.headers.get('cache-control'), 'no-cache')
    assert.match(sw.headers.get('content-type'), /javascript/)
    const script = await sw.text()
    // A single missing asset would make Cache.addAll reject the entire install.
    const dist = 'apps/app/dist'
    for (const entry of await readdir(dist, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || ['sw.js', '_headers', '_redirects'].includes(entry.name)) continue
      if (entry.name.startsWith('.') || entry.name.endsWith('.map')) continue
      const file = join(entry.parentPath, entry.name)
      const name = relative(dist, file).split(sep).join('/')
      const url = name === 'index.html' ? '/' : '/' + name
      assert.ok(script.includes(JSON.stringify(url)), 'offline manifest missing ' + name)
      const response = await get(url, { redirect: 'manual' })
      assert.equal(response.status, 200, url)
      const body = Buffer.from(await response.arrayBuffer())
      assert.ok(body.equals(await readFile(file)), 'wrong asset at ' + url)
    }
    const credits = await (await get('/animals/credits.txt')).text()
    assert.match(credits, /CC BY-SA 4\.0/)
    for (const name of ['cat', 'dog', 'bird', 'chicken', 'goat', 'cow']) {
      for (const extension of ['jpg', 'wav']) {
        const file = name + '.' + extension
        const path = '/animals/' + file
        const response = await get(path)
        assert.equal(response.status, 200, file)
        assert.ok(credits.includes(file), 'missing credit for ' + file)
        const body = Buffer.from(await response.arrayBuffer())
        const original = await readFile('apps/app/public' + path)
        assert.ok(body.equals(original), file + ' changed in transit')
      }
    }
  })
})
