import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export const sites = {
  app: 'https://app.glean.ianm.app',
  marketing: 'https://glean.ianm.app',
}

// Use the exact files from the tested build. A generic 200 could be the old
// release, an SPA fallback instead of a sound, or a Cloudflare error page.
export async function verifySite(site, get, headerOrigin = sites[site]) {
  const dist = 'apps/' + site + '/dist'
  const entries = await readdir(dist, { recursive: true, withFileTypes: true })
  const assets = entries
    .filter(entry => entry.isFile() && !['_headers', '_redirects'].includes(entry.name))
    .filter(entry => !entry.name.startsWith('.') && !entry.name.endsWith('.map'))
    .map(entry => join(entry.parentPath, entry.name))
  assert.ok(assets.includes(join(dist, 'index.html')), 'Missing ' + site + ' build')
  const check = async file => {
    const name = relative(dist, file).split(sep).join('/')
    const path = name === 'index.html' ? '/' : '/' + name
    const response = await get(path, { redirect: 'manual' })
    assert.equal(response.status, 200, site + path + ' returned HTTP ' + response.status)
    const body = Buffer.from(await response.arrayBuffer())
    assert.ok(body.equals(await readFile(file)), site + path + ' differs from the verified build')
    if (path === '/sw.js') {
      assert.equal(response.headers.get('cache-control'), 'no-cache')
      assert.match(response.headers.get('content-type') ?? '', /javascript/)
    }
  }
  for (let i = 0; i < assets.length; i += 6) {
    await Promise.all(assets.slice(i, i + 6).map(check))
  }
  const health = await get('/api/health')
  if (site === 'app') {
    assert.equal(health.status, 200)
    assert.equal(health.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await health.json(), { service: 'glean', status: 'ok' })
    const session = await get('/api/auth/session')
    assert.equal(session.status, 200)
    assert.equal(session.headers.get('cache-control'), 'no-store')
    assert.equal(session.headers.get('set-cookie'), null)
    assert.deepEqual(await session.json(), { account: null })
    const sync = await get('/api/sync/head')
    assert.equal(sync.status, 401, 'Sync must require a session')
    assert.equal(sync.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await sync.json(), { error: 'signed_out' })
    // Discovery is outside /api. The SPA fallback must never swallow it.
    const issuer = await get('/.well-known/oauth-authorization-server')
    assert.equal(issuer.status, 200)
    const metadata = await issuer.json()
    assert.equal(metadata.issuer, sites.app)
    assert.ok(metadata.code_challenge_methods_supported.includes('S256'))
    const resource = '/.well-known/oauth-protected-resource/api/mcp'
    const protectedResource = await get(resource)
    assert.equal(protectedResource.status, 200)
    const access = await protectedResource.json()
    assert.equal(access.resource, sites.app + '/api/mcp')
    assert.deepEqual(access.scopes_supported, ['library:manage'])
    const challenge = await get('/api/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(challenge.status, 401)
    assert.equal(challenge.headers.get('www-authenticate'), 'Bearer resource_metadata="' + headerOrigin + resource + '", scope="library:manage"')
    assert.equal(challenge.headers.get('cache-control'), 'no-store')
    await challenge.body?.cancel()
    for (const path of ['/api/drafts', '/api/connections']) {
      const privatePage = await get(path)
      assert.equal(privatePage.status, 401)
      assert.equal(privatePage.headers.get('cache-control'), 'no-store')
      await privatePage.body?.cancel()
    }
    const missing = await get('/api/missing')
    assert.equal(missing.status, 404)
    assert.deepEqual(await missing.json(), { error: 'not_found' })
  } else {
    assert.equal(health.status, 404, 'Marketing must not expose the app API')
    await health.body?.cancel()
  }
  return assets.length
}

export async function verifyLive(site, retries = 0) {
  const get = (path, options) => fetch(sites[site] + path, {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12_000), ...options,
  })
  for (let attempt = 0; ; attempt++) {
    try {
      const count = await verifySite(site, get)
      if (site === 'app') {
        // Exercise the session lookup and D1 schema without sending mail,
        // creating an account, or using anyone's credentials.
        const expired = await get('/api/auth/session', {
          headers: { Cookie: '__Host-glean-session=' + '0'.repeat(64) },
        })
        assert.equal(expired.status, 200, 'Account storage unavailable')
        assert.ok((await expired.json()).account === null, 'Unexpected session')
      }
      console.log('Verified ' + sites[site] + ' (' + count + ' assets and API routing)')
      return
    } catch (error) {
      if (attempt >= retries) throw error
      const seconds = Math.min(2 ** (attempt + 1), 20)
      console.warn(site + ' verification failed. Retrying in ' + seconds + 's.', error.message)
      await delay(seconds * 1000)
    }
  }
}

if (import.meta.main) {
  for (const site of Object.keys(sites)) await verifyLive(site)
}
