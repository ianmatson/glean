import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import type { EmailMessageBuilder } from '@cloudflare/workers-types'
import type { Env } from '../src/auth.ts'
import type { Account } from '../src/accounts.ts'
import api from '../src/index.ts'

const origin = 'https://app.glean.ianm.app'
const email = 'reader+one@example.org'
const sessionName = '__Host-glean-session'
const codeName = '__Host-glean-code'
const messages: EmailMessageBuilder[] = []
let env: Env['Bindings']
let close: () => Promise<void>

before(async () => {
  // Real local D1 with the production schema. Neither Wrangler nor the mail
  // stub has access to production resources or real recipient addresses.
  const proxy = await getPlatformProxy<Env['Bindings']>({
    configPath: 'wrangler.jsonc', remoteBindings: false, persist: false, envFiles: [],
  })
  close = proxy.dispose
  const db = proxy.env.ACCOUNTS
  for (const file of (await readdir('migrations')).filter(name => name.endsWith('.sql')).sort()) {
    const sql = await readFile('migrations/' + file, 'utf8')
    await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)))
  }
  env = {
    ACCOUNTS: db,
    LIBRARY: proxy.env.LIBRARY,
    SYNC_LIMIT: proxy.env.SYNC_LIMIT,
    AUTH_LIMIT: { async limit() { return { success: true } } },
    EMAIL: {
      async send(message) {
        if (!('subject' in message)) throw new Error('Expected composed email')
        messages.push(message)
        return { messageId: 'local' }
      },
    },
  }
})
after(async () => close?.())
beforeEach(async () => {
  messages.length = 0
  const db = env.ACCOUNTS
  await db.batch([db.prepare('DELETE FROM sign_in_codes'), db.prepare('DELETE FROM accounts')])
})

function request(path: string, data?: unknown, cookie = '', options: {
  headers?: Record<string, string>
  bindings?: Partial<Env['Bindings']>
  host?: string
} = {}) {
  const url = (options.host ?? origin) + '/api/auth/' + path
  return api.fetch(new Request(url, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json', ...options.headers },
    body: data === undefined ? undefined : JSON.stringify(data),
  }), { ...env, ...options.bindings })
}

function getCookie(response: Response, name: string) {
  const entry = response.headers.getSetCookie().find(s => s.startsWith(name + '='))
  assert.ok(entry, 'expected ' + name)
  assert.match(entry, /; HttpOnly/)
  assert.match(entry, /; Secure/)
  assert.match(entry, /; Path=\//)
  assert.match(entry, /; SameSite=Strict/)
  assert.doesNotMatch(entry, /; Domain=/i)
  return entry.split(';')[0]!
}

async function send(address = email) {
  const response = await request('code', { email: address })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { sent: true, retryAfter: 60 })
  const cookie = getCookie(response, codeName)
  const delivery = messages.at(-1)
  assert.equal(delivery?.from, 'signin@glean.ianm.app')
  assert.equal(delivery?.to, address.trim().toLowerCase())
  assert.doesNotMatch(delivery!.subject, /[0-9]{6}/)
  const code = delivery?.text?.match(/\b[0-9]{6}\b/)?.[0]
  assert.ok(code)
  return { cookie, code }
}

async function login(address = email, previous = '') {
  const { code, cookie } = await send(address)
  const response = await request('verify', { code, email: address }, [cookie, previous].filter(Boolean).join('; '))
  assert.equal(response.status, 200)
  assert.equal(getCookie(response, codeName), codeName + '=')
  const session = getCookie(response, sessionName)
  const { account } = await response.json() as { account: Account }
  assert.deepEqual(Object.keys(account).sort(), ['email', 'id'])
  assert.equal(account.email, address.trim().toLowerCase())
  assert.match(account.id, /^[0-9a-f-]{36}$/)
  return { session, account }
}

async function session(cookie = '') {
  const response = await request('session', undefined, cookie)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  return response.json()
}

test('only a verified mailbox creates an identity and the device receives a separate opaque session', async () => {
  assert.deepEqual(await session(), { account: null })
  const { cookie, code } = await send('  Reader+One@EXAMPLE.ORG ')
  const db = env.ACCOUNTS
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM accounts').first('n'), 0)
  const row = await db.prepare('SELECT * FROM sign_in_codes').first()
  assert.ok(row)
  assert.ok(!Object.values(row).some(x => [email, code, cookie.split('=')[1]].includes(String(x))))
  const response = await request('verify', { email, code }, cookie)
  assert.equal(response.status, 200)
  const signedIn = await response.json() as { account: Account }
  assert.equal(signedIn.account.email, email)
  const auth = getCookie(response, sessionName)
  assert.deepEqual(await session(auth), signedIn)
  assert.notEqual(await db.prepare('SELECT token_hash FROM sessions').first('token_hash'), auth.split('=')[1])
  assert.deepEqual(await session(cookie), { account: null })
  assert.equal((await request('verify', { email, code }, cookie)).status, 400)
  const logout = await request('logout', { accountId: signedIn.account.id }, auth)
  assert.equal(getCookie(logout, sessionName), sessionName + '=')
  assert.deepEqual(await logout.json(), { account: null })
  assert.deepEqual(await session(auth), { account: null })
  assert.equal((await request('logout', { accountId: signedIn.account.id }, auth)).status, 200)
})

test('identity survives sign-out, device sessions are independent, stale sign-out cannot close a different account', async () => {
  const first = await login()
  await env.ACCOUNTS.prepare('UPDATE sign_in_codes SET sent_at = sent_at - 61').run()
  const second = await login(email.toUpperCase())
  assert.deepEqual(first.account, second.account)
  assert.notEqual(first.session, second.session)
  const other = await login('reader+two@example.org', first.session)
  assert.notEqual(first.account.id, other.account.id)
  assert.deepEqual(await session(first.session), { account: null })
  const late = await request('logout', { accountId: first.account.id }, other.session)
  assert.equal(late.headers.get('set-cookie'), null)
  assert.deepEqual(await session(other.session), { account: other.account })
  assert.deepEqual(await session(second.session), { account: first.account })
  await env.ACCOUNTS.prepare('UPDATE sessions SET expires_at = 0').run()
  assert.deepEqual(await session(second.session), { account: null })
})

test('code is bound to its requesting browser and email, and at most one simultaneous verification succeeds', async () => {
  const { cookie, code } = await send()
  const second = await send('another@example.org')
  for (const [address, context] of [[email, ''], [email, second.cookie], ['another@example.org', cookie]] as const) {
    const response = await request('verify', { email: address, code }, context)
    assert.equal(response.status, 400)
    assert.deepEqual(await response.json(), { error: 'invalid_code' })
  }
  const responses = await Promise.all([1, 2, 3].map(() => request('verify', { email, code }, cookie)))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 400, 400])
})

test('the fifth incorrect attempt spends a code, and a fresh code expires after ten minutes', async () => {
  const { cookie, code } = await send()
  const wrong = code === '000000' ? '000001' : '000000'
  for (let i = 0; i < 5; i++) {
    assert.equal((await request('verify', { email, code: wrong }, cookie)).status, 400)
  }
  assert.equal((await request('verify', { email, code }, cookie)).status, 400)
  await env.ACCOUNTS.prepare('UPDATE sign_in_codes SET sent_at = sent_at - 61').run()
  const fresh = await send()
  await env.ACCOUNTS.prepare('UPDATE sign_in_codes SET sent_at = sent_at - 600').run()
  assert.equal((await request('verify', { email, code: fresh.code }, fresh.cookie)).status, 400)
})

test('parallel sends share a cooldown, a resend replaces the old code and the hourly cap persists across devices', async () => {
  const responses = await Promise.all([1, 2, 3].map(() => request('code', { email })))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 429, 429])
  assert.equal(messages.length, 1)
  const oldCookie = getCookie(responses.find(r => r.status === 200)!, codeName)
  const oldCode = messages[0]!.text!.match(/\b[0-9]{6}\b/)![0]!
  for (let i = 0; i < 5; i++) {
    await env.ACCOUNTS.prepare('UPDATE sign_in_codes SET sent_at = sent_at - 61').run()
    await send()
  }
  assert.equal((await request('verify', { email, code: oldCode }, oldCookie)).status, 400)
  const limited = await request('code', { email })
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get('retry-after')) > 3000)
  assert.equal(messages.length, 6)
  await env.ACCOUNTS.prepare('UPDATE sign_in_codes SET sent_at = 0').run()
  await send()
  assert.equal(await env.ACCOUNTS.prepare('SELECT COUNT(*) AS n FROM sign_in_codes').first('n'), 1)
})

test('a throttled resend preserves the original code and a fresh login rotates the old session', async () => {
  const { cookie, code } = await send()
  const blocked = await request('code', { email: email.toUpperCase() })
  assert.equal(blocked.status, 429)
  assert.equal(blocked.headers.get('set-cookie'), null)
  assert.equal(messages.length, 1)
  const verified = await request('verify', { email, code }, cookie)
  assert.equal(verified.status, 200)
  const previous = getCookie(verified, sessionName)
  const first = await verified.json() as { account: Account }
  await env.ACCOUNTS.prepare('UPDATE sign_in_codes SET sent_at = sent_at - 61').run()
  const fresh = await login(email, previous)
  assert.deepEqual(first.account, fresh.account)
  assert.deepEqual(await session(previous), { account: null })
  assert.deepEqual(await session(fresh.session), first)
})

test('the pilot delivery budget spans recipients and recovers as requests age out', async () => {
  const db = env.ACCOUNTS
  // Seed delivery counts without constructing or sending dozens of emails.
  await db.prepare(`
    WITH RECURSIVE attempts(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM attempts WHERE n < 90)
    INSERT INTO sign_in_codes(browser_hash, address_hash, sent_at)
    SELECT 'request-' || n, 'address-' || n, unixepoch() - n FROM attempts
  `).run()
  const denied = await request('code', { email })
  assert.equal(denied.status, 429)
  assert.ok(Number(denied.headers.get('retry-after')) > 86000)
  assert.equal(messages.length, 0)
  await db.prepare("UPDATE sign_in_codes SET sent_at = 0 WHERE browser_hash = 'request-90'").run()
  await send()
  assert.equal(messages.length, 1)
})

test('no account or usable code after a mail provider error, and an outage cannot masquerade as signed out', async () => {
  const failure = async (): Promise<never> => { throw new Error('private delivery details') }
  const unavailable = await request('code', { email }, '', { bindings: { EMAIL: { send: failure } } })
  assert.equal(unavailable.status, 503)
  assert.equal(unavailable.headers.get('set-cookie'), null)
  assert.deepEqual(await unavailable.json(), { error: 'unavailable' })
  const db = env.ACCOUNTS
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM accounts').first('n'), 0)
  assert.equal(await db.prepare('SELECT COUNT(verifier) AS n FROM sign_in_codes').first('n'), 0)
  const response = await request('session', undefined, sessionName + '=' + 'c'.repeat(64), { bindings: { ACCOUNTS: undefined } })
  assert.equal(response.status, 503)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await response.json(), { error: 'unavailable' })
})

test('rejects cross-origin requests, non-JSON, oversize bodies, malformed recipients and blocked clients', async () => {
  const forbidden: Record<string, string>[] = [{ Origin: 'https://glean.ianm.app' }, { Origin: '' }, { 'Sec-Fetch-Site': 'cross-site' }]
  for (const headers of forbidden) {
    assert.equal((await request('code', { email }, '', { headers })).status, 403)
  }
  assert.equal((await request('code', { email }, '', { host: 'https://other.example.org' })).status, 403)
  assert.equal((await request('code', { email }, '', { headers: { 'Content-Type': 'text/plain' } })).status, 415)
  assert.equal((await request('code', { email: 'x'.repeat(2048) })).status, 413)
  for (const input of [null, [email], {}, '', 'only@local', 'a...b@example.org', email + ',b@example.org', email + '\r\nBcc: a@example.org']) {
    const result = await request('code', { email: input })
    assert.deepEqual(await result.json(), { error: 'invalid_email' })
  }
  const limited = await request('code', { email }, '', {
    bindings: { AUTH_LIMIT: { async limit() { return { success: false } } } },
  })
  assert.equal(limited.status, 429)
  assert.equal(limited.headers.get('retry-after'), '60')
  assert.equal(messages.length, 0)
})
