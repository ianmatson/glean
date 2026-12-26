import { strict as assert } from 'node:assert'
import { readFile, readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { unstable_startWorker as startWorker } from 'wrangler'
import { sites, verifySite } from './smoke.mjs'

// Launch the real production bundles on loopback, without touching public DNS.
async function localWorker(t, workspace) {
  const { hostname } = new URL(sites[workspace])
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
  await root.body?.cancel()
  await verifySite(workspace, get)
  return get
}

test('the marketing site keeps app-only endpoints and media paths separate', async (t) => {
  const get = await localWorker(t, 'marketing')
  const home = await (await get('/')).text()
  assert.match(home, /href="https:\/\/app\.glean\.ianm\.app[/?#"]/, 'the published site must link to the app')
  for (const path of ['/sw.js', '/animals/cat.wav']) {
    const response = await get(path)
    assert.equal(response.status, 404, path)
    await response.body?.cancel()
  }
})

test('published audio matches the credited public examples and neither build contains backups', async () => {
  const samples = 'apps/app/public/animals'
  const credits = await readFile(samples + '/credits.txt', 'utf8')
  for (const site of ['app', 'marketing']) {
    const dist = 'apps/' + site + '/dist'
    for (const entry of await readdir(dist, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue
      const file = join(entry.parentPath, entry.name)
      const path = relative(dist, file).split(sep).join('/')
      // Do not include a potentially private filename or media bytes in CI logs.
      assert.ok(!/\.(?:glean|zip|sqlite\d*|db)$/i.test(path), site + ' contains a backup or database')
      if (!/\.(?:wav|m4a|mp3|aac|flac|oga|ogg|opus|mp4|webm|mov)$/i.test(path)) continue
      const directory = site === 'app' ? 'animals/' : 'demo/'
      assert.ok(path === directory + entry.name && credits.includes(entry.name + ' ·'), site + ' contains uncredited media')
      const sample = await readFile(join(samples, entry.name))
      assert.ok((await readFile(file)).equals(sample), site + ' audio differs from the public sample')
    }
  }
})

test('app navigation fallback leaves the API and static files intact', async (t) => {
  const get = await localWorker(t, 'app')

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
