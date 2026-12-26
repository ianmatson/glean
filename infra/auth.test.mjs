import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createTestHarness } from 'wrangler'

// A private, disposable directory keeps simulated mail separate from other
// Wrangler sessions. Never connect the tests to a real sender or database.
async function isolatedApp(t) {
  const path = resolve('infra/app.jsonc')
  const config = JSON.parse(await readFile(path, 'utf8'))
  const local = JSON.parse(await readFile('apps/api/wrangler.jsonc', 'utf8'))
  for (const key of ['send_email', 'ratelimits']) assert.deepEqual(config[key], local[key])
  const [db] = config.d1_databases
  assert.equal(db.database_id, local.d1_databases[0].database_id)
  assert.deepEqual(config.send_email, [{ name: 'EMAIL', allowed_sender_addresses: ['signin@glean.ianm.app'] }])
  assert.equal(db.remote, undefined)
  config.main = resolve(dirname(path), config.main)
  config.assets.directory = resolve(dirname(path), config.assets.directory)
  db.migrations_dir = resolve(dirname(path), db.migrations_dir)
  const root = await mkdtemp(join(tmpdir(), 'glean-inbox-'))
  const inbox = join(root, '.wrangler/tmp/email')
  await mkdir(inbox, { recursive: true })
  await writeFile(join(root, 'wrangler.jsonc'), JSON.stringify(config))
  const server = createTestHarness({ root, workers: [{ configPath: 'wrangler.jsonc' }] })
  t.after(async () => {
    try { await server.close() } finally { await rm(root, { recursive: true, force: true }) }
  })
  const { url } = await server.listen()
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  await server.getWorker().applyD1Migrations('ACCOUNTS')
  function call(route, cookie = '', data) {
    return fetch(new URL('/api/auth/' + route, url), {
      redirect: 'error',
      headers: { Origin: url.origin, Cookie: cookie, 'Content-Type': 'application/json' },
      method: data ? 'POST' : 'GET', body: JSON.stringify(data),
    })
  }
  return { inbox, call }
}

async function deliveredCode(inbox) {
  // Miniflare saves the text part in a background task and removes it on shutdown.
  for (let attempt = 0; attempt < 100; attempt++) {
    const paths = await readdir(inbox, { recursive: true })
    const path = paths.find(name => name.endsWith('.txt'))
    if (path) {
      const message = await readFile(join(inbox, path), 'utf8')
      const code = message.match(/\b[0-9]{6}\b/)?.[0]
      if (code) return code
    }
    await delay(50)
  }
  assert.fail('No code in the local test inbox')
}

function cookie(response, name) {
  const header = response.headers.getSetCookie().find(value => value.startsWith(name + '='))
  assert.ok(header, 'Expected ' + name + ' cookie')
  return header.split(';')[0]
}

test('the compiled app Worker signs in through a simulated inbox and revokes the session', async t => {
  const { inbox, call } = await isolatedApp(t)
  const email = 'lesson@example.org'
  const sent = await call('code', '', { email })
  assert.equal(sent.status, 200)
  assert.deepEqual(await sent.json(), { sent: true, retryAfter: 60 })
  const browser = cookie(sent, 'glean-code')
  const code = await deliveredCode(inbox)
  const signedIn = await call('verify', browser, { email, code })
  assert.equal(signedIn.status, 200)
  const session = cookie(signedIn, 'glean-session')
  const { account } = await signedIn.json()
  assert.equal(account.email, email)
  assert.deepEqual(await (await call('session', session)).json(), { account })
  const signedOut = await call('logout', session, { accountId: account.id })
  assert.equal(signedOut.status, 200)
  assert.deepEqual(await (await call('session', session)).json(), { account: null })
})
