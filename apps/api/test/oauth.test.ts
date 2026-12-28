import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { after, before, beforeEach, test } from 'node:test'
import { Hono } from 'hono'
import { getPlatformProxy, unstable_splitSqlQuery } from 'wrangler'
import { signIn } from '../src/accounts.ts'
import type { Env } from '../src/auth.ts'
import api from '../src/index.ts'
import { bearer } from '../src/oauth.ts'

const host = 'https://app.glean.ianm.app'
const resource = host + '/api/mcp'
const scope = 'library:manage'
const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect'
const verifier = 'test-abc_123~.'.repeat(4)
const pkce = createHash('sha256').update(verifier).digest('base64url')
const state = 'opaque + value/?&='
const probe = new Hono<Env>()
probe.get('/api/mcp', async c => c.json({ owner: await bearer(c) }))

type Session = Awaited<ReturnType<typeof signIn>>
let env: Env['Bindings']
let close: () => Promise<void>
let alice: Session
let bob: Session

function platform() {
  return getPlatformProxy<Env['Bindings']>({
    configPath: 'wrangler.jsonc', remoteBindings: false, persist: false, envFiles: [],
  })
}

async function migrate(db: Env['Bindings']['ACCOUNTS'], file: string) {
  const sql = await readFile('migrations/' + file, 'utf8')
  await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)))
}

before(async () => {
  const proxy = await platform()
  close = proxy.dispose
  const db = proxy.env.ACCOUNTS
  for (const file of (await readdir('migrations')).filter(name => name.endsWith('.sql')).sort()) {
    await migrate(db, file)
  }
  env = { ...proxy.env, ACCOUNTS: db, AUTH_LIMIT: { async limit() { return { success: true } } } }
})
after(async () => close?.())
beforeEach(async () => {
  const db = env.ACCOUNTS
  await db.batch([db.prepare('DELETE FROM accounts'), db.prepare('DELETE FROM oauth_clients')])
  alice = await signIn(db, 'alice@example.org', undefined)
  bob = await signIn(db, 'bob@example.org', undefined)
})

function request(path: string, options: RequestInit = {}, origin = host, bindings = env) {
  return api.fetch(new Request(origin + path, options), bindings)
}

async function register(data: Record<string, unknown> = {}) {
  return request('/api/oauth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token_endpoint_auth_method: 'none', client_name: 'Untrusted', redirect_uris: [redirect], ...data }),
  })
}

async function client(data: Record<string, unknown> = {}) {
  const response = await register(data)
  assert.equal(response.status, 201)
  const record = await response.json() as { client_id: string }
  assert.match(record.client_id, /^[a-f0-9]{64}$/)
  assert.equal('client_secret' in record, false)
  return record.client_id
}

function authorize(id: string, fields: Record<string, string> = {}) {
  const params = new URLSearchParams({
    response_type: 'code', client_id: id, resource, redirect_uri: redirect, state,
    code_challenge_method: 'S256', code_challenge: pkce, ...fields,
  })
  return request('/api/oauth/authorize?' + params)
}

async function start(data: Record<string, unknown> = {}, callback = redirect) {
  const id = await client({ redirect_uris: [callback], ...data })
  const response = await authorize(id, { redirect_uri: callback })
  const location = response.headers.get('location')!
  assert.equal(response.status, 302)
  assert.match(location, /^\/#\/connect\/[a-f0-9]{64}$/)
  const cookie = response.headers.get('set-cookie')!
  assert.match(cookie, /^__Host-glean-oauth=[a-f0-9]{64};/)
  assert.match(cookie, /Secure/)
  assert.match(cookie, /HttpOnly/)
  const path = '/api/connections/requests/' + location.split('/').at(-1)
  return { id, path, cookie: cookie.split(';')[0]!, callback }
}

function browser(path: string, session: Session, cookie = '', data?: Record<string, unknown>, headers: Record<string, string> = {}) {
  return request(path, {
    method: data ? 'POST' : 'GET',
    headers: {
      Origin: host, 'X-Glean-Account': session.account.id, 'Content-Type': 'application/json',
      Cookie: ['__Host-glean-session=' + session.token, cookie].filter(Boolean).join('; '), ...headers,
    },
    body: data ? JSON.stringify({ accountId: session.account.id, ...data }) : undefined,
  })
}

async function consent(info: Awaited<ReturnType<typeof start>>, allow = true) {
  const response = await browser(info.path, alice, info.cookie, { allow, libraryAccess: true })
  assert.equal(response.status, 200)
  const destination = new URL((await response.json() as { redirect: string }).redirect)
  assert.equal(destination.origin + destination.pathname, info.callback)
  assert.equal(destination.searchParams.get('iss'), host)
  assert.equal(destination.searchParams.get('state'), state)
  return destination.searchParams
}

async function grant(data: Record<string, unknown> = {}) {
  const info = await start(data)
  const params = await consent(info)
  const code = params.get('code')!
  assert.match(code, /^[a-f0-9]{64}$/)
  return {
    grant_type: 'authorization_code', client_id: info.id, resource, code, code_verifier: verifier, redirect_uri: info.callback,
  }
}

function form(input: Record<string, string>, endpoint = 'token') {
  return request('/api/oauth/' + endpoint, { method: 'POST', body: new URLSearchParams(input) })
}

async function exchange(input: Record<string, string>) {
  const response = await form(input)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const token = await response.json() as { access_token: string; refresh_token?: string; scope: string; expires_in: number }
  assert.equal(token.scope, scope)
  assert.match(token.access_token, /^[a-f0-9]{64}$/)
  return token
}

function refresh(client_id: string, refresh_token: string) {
  return { grant_type: 'refresh_token', client_id, refresh_token, resource }
}

async function access(token: string, origin = host) {
  const response = await probe.fetch(new Request(origin + '/api/mcp', {
    headers: { Authorization: 'Bearer ' + token, Cookie: '__Host-glean-session=' + bob.token },
  }), env)
  return (await response.json() as { owner: string | null }).owner
}

test('MCP discovery identifies one audience, issuer, PKCE method and full library scope', async () => {
  for (const suffix of ['/api/mcp', '']) {
    const meta = await request('/.well-known/oauth-protected-resource' + suffix)
    assert.deepEqual(await meta.json(), {
      resource, scopes_supported: [scope], authorization_servers: [host], bearer_methods_supported: ['header'],
    })
  }
  const path = '/.well-known/oauth-authorization-server'
  const meta = await (await request(path)).json() as Record<string, unknown>
  assert.equal(meta.issuer, host)
  assert.equal(meta.authorization_endpoint, host + '/api/oauth/authorize')
  assert.equal(meta.registration_endpoint, host + '/api/oauth/register')
  assert.equal(meta.token_endpoint, host + '/api/oauth/token')
  assert.equal(meta.authorization_response_iss_parameter_supported, true)
  assert.deepEqual(meta.scopes_supported, [scope])
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256'])
  assert.deepEqual(meta.token_endpoint_auth_methods_supported, ['none'])
  assert.equal((await request(path, {}, 'https://elsewhere.example')).status, 403)
})

test('only recognized callbacks get built-in consent labels', async () => {
  for (const [callback, label] of [
    [redirect, 'ChatGPT'], ['https://chatgpt.com/connector/oauth/ab_c-12', 'ChatGPT'],
    ['https://claude.ai/api/mcp/auth_callback', 'Claude'], ['http://127.0.0.1:12345/callback', 'Local app'],
    ['http://localhost:4321/complete', 'Local app'],
    ['https://practice.example.org/auth/callback', 'practice.example.org'],
  ] as const) {
    const info = await start({}, callback)
    const response = await browser(info.path, alice, info.cookie)
    assert.deepEqual(await response.json(), { client: label, redirectOrigin: new URL(callback).origin, libraryAccess: true })
  }
  for (const callback of [
    'https://chatgpt.com.example/connector_platform_oauth_redirect', 'http://localhost.example:8080/',
    'http://localhost:99999/', 'http://127.0.0.1:1234@elsewhere.example/', 'http://example.org:3000/',
    redirect + '#test', redirect + '?query', 'https://claude.ai/api/mcp/auth_callback/other', 'data:,x', 'javascript:1',
  ]) assert.equal((await register({ redirect_uris: [callback] })).status, 400)
  for (const invalid of [
    { response_types: ['token'] }, { grant_types: ['implicit'] }, { token_endpoint_auth_method: 'client_secret_post' },
    { redirect_uris: [] }, { scope: 'library:read' },
  ]) assert.equal((await register(invalid)).status, 400)
  const id = await client()
  for (const callback of ['https://claude.ai/api/mcp/auth_callback', redirect + '#fragment']) {
    const response = await authorize(id, { redirect_uri: callback })
    assert.equal(response.status, 400)
    assert.equal(response.headers.get('location'), null)
  }
  for (const [key, invalid] of Object.entries({
    code_challenge_method: 'plain', code_challenge: 'invalid', scope: 'library:read', response_type: 'token',
    resource: host + '/api/sync',
  })) {
    const response = await authorize(id, { [key]: invalid })
    const location = new URL(response.headers.get('location')!)
    assert.ok(location.searchParams.has('error'))
    assert.equal(location.searchParams.get('iss'), host)
    assert.equal(location.searchParams.get('state'), state)
    assert.equal(response.headers.get('set-cookie'), null)
  }
})

test('a hosted app can connect with PKCE. The selected callback determines identity and binds the code', async () => {
  const callback = 'https://practice.example.org:8443/oauth/glean-return'
  const info = await start({ client_name: 'ChatGPT', redirect_uris: [redirect, callback] }, callback)
  const identity = { client: 'practice.example.org:8443', redirectOrigin: 'https://practice.example.org:8443', libraryAccess: true }
  assert.deepEqual(await (await browser(info.path, alice, info.cookie)).json(), identity)
  for (const other of [
    callback + '/', callback.replace(':8443', ''), callback.replace('practice', 'Practice'),
    callback.replace('glean-return', 'different'), callback.replace('practice', 'another'),
  ]) {
    const response = await authorize(info.id, { redirect_uri: other })
    assert.equal(response.status, 400)
    assert.equal(response.headers.get('location'), null)
    assert.equal(response.headers.get('set-cookie'), null)
  }
  const params = await consent(info)
  const input = {
    grant_type: 'authorization_code', client_id: info.id, code: params.get('code')!, resource,
    redirect_uri: callback, code_verifier: verifier,
  }
  // Even another registered destination may not redeem this callback's code.
  assert.equal((await form({ ...input, redirect_uri: redirect })).status, 400)
  assert.equal((await form({ ...input, code_verifier: 'X'.repeat(43) })).status, 400)
  const token = await exchange(input)
  assert.equal(await access(token.access_token), alice.account.id)
  const { connections } = await (await browser('/api/connections', alice)).json() as { connections: typeof identity[] }
  assert.equal(connections[0]?.client, identity.client)
  assert.equal(connections[0]?.redirectOrigin, identity.redirectOrigin)
  const mixed = await start({ client_name: 'Claude', redirect_uris: [callback, redirect] })
  assert.deepEqual(await (await browser(mixed.path, alice, mixed.cookie)).json(), {
    client: 'ChatGPT', redirectOrigin: 'https://chatgpt.com', libraryAccess: true,
  })
})

test('hosted callbacks require an unambiguous HTTPS DNS name and path', async () => {
  const mixedCase = await start({ client_name: 'Claude' }, 'https://Study.Example.org/auth/glean')
  assert.deepEqual(await (await browser(mixedCase.path, alice, mixedCase.cookie)).json(), {
    client: 'study.example.org', redirectOrigin: 'https://study.example.org', libraryAccess: true,
  })
  for (const callback of [
    'https://study.example.org', 'https://study.example.org/', 'https://study.example.org/cb?',
    'https://study.example.org/cb#', 'https://study.example.org/cb?next=other', 'https://study.example.org/cb#other',
    'https://study.example.org//other', 'https://study.example.org/auth/../cb', 'https://study.example.org/%2e%2e/cb',
    'https://user:password@study.example.org/cb', 'https://@study.example.org/cb', 'https://study.example.org\\@other.org/cb',
    'https://study.example.org:65536/cb', 'https://study.example.org:0/cb', 'https://study.example.org./cb',
    'https://example/cb', 'https://studio.localhost/cb', 'https://studio.local/cb', 'https://studio.internal/cb',
    'https://127.0.0.1/cb', 'https://127.1/cb', 'https://2130706433/cb', 'https://192.0.2.5/cb', 'https://[::1]/cb',
    'https://bad..example.org/cb', 'https://-bad.example.org/cb', 'https://*.example.org/cb', 'https://bad_.example.org/cb',
    'https://CHATGPT.com/cb', 'https://claude.ai.example.org/cb', 'https://example.chatgpt.com/cb',
    'https://chatgpt%2ecom/connector_platform_oauth_redirect', 'http://study.example.org/cb',
  ]) {
    const response = await register({ redirect_uris: [redirect, callback] })
    assert.equal(response.status, 400, callback)
    assert.deepEqual(await response.json(), { error: 'invalid_redirect_uri' })
  }
})

test('only full access is advertised and accepted. Stale consent cannot issue or consume a grant', async () => {
  const registration = await (await register()).json() as { scope: string }
  assert.equal(registration.scope, scope)
  const info = await start({ scope })
  for (const invalid of ['lessons:draft', 'lessons:draft library:manage', '']) {
    assert.equal((await register({ scope: invalid })).status, 400)
    const response = await authorize(info.id, { scope: invalid })
    assert.equal(new URL(response.headers.get('location')!).searchParams.get('error'), 'invalid_scope')
    assert.equal(response.headers.get('set-cookie'), null)
  }
  for (const libraryAccess of [undefined, false, 'true', 1, null]) {
    assert.equal((await browser(info.path, alice, info.cookie, { allow: true, libraryAccess })).status, 400)
  }
  assert.deepEqual(await (await browser('/api/connections', alice)).json(), { connections: [] })
  const approved = await consent(info)
  const input = {
    grant_type: 'authorization_code', client_id: info.id, resource, code: approved.get('code')!, code_verifier: verifier,
  }
  const oldScope = 'lessons:draft'
  assert.deepEqual(await (await form({ ...input, scope: oldScope })).json(), { error: 'invalid_scope' })
  const token = await exchange({ ...input, scope })
  const next = refresh(info.id, token.refresh_token!)
  assert.deepEqual(await (await form({ ...next, scope: oldScope })).json(), { error: 'invalid_scope' })
  assert.equal(await access((await exchange(next)).access_token), alice.account.id)
})

test('legacy browsers and tokens cannot skip fresh approval. An existing client can reconnect', async () => {
  const pending = await start()
  const issued = await grant()
  const active = await grant()
  const token = await exchange(active)
  const db = env.ACCOUNTS
  await db.batch([
    db.prepare('UPDATE oauth_requests SET library_access = 0'),
    db.prepare('UPDATE oauth_connections SET library_access = 0'),
  ])
  assert.equal((await browser(pending.path, alice, pending.cookie)).status, 404)
  assert.equal((await browser(pending.path, alice, pending.cookie, { allow: true, libraryAccess: true })).status, 404)
  assert.deepEqual(await (await browser('/api/connections', alice)).json(), { connections: [] })
  assert.equal(await access(token.access_token), null)
  for (const attempt of [issued, refresh(active.client_id, token.refresh_token!)]) {
    assert.deepEqual(await (await form(attempt)).json(), { error: 'invalid_grant' })
    assert.deepEqual(await (await form({ ...attempt, scope })).json(), { error: 'invalid_grant' })
  }
  const retry = await authorize(active.client_id, { scope })
  const cookie = retry.headers.get('set-cookie')!.split(';')[0]!
  const path = '/api/connections/requests/' + retry.headers.get('location')!.split('/').at(-1)
  const approved = await consent({ id: active.client_id, path, cookie, callback: redirect })
  const fresh = await exchange({ ...active, code: approved.get('code')! })
  assert.equal(await access(fresh.access_token), alice.account.id)
  assert.equal(await access(token.access_token), null)
})

test('the migration disables old requests, codes and tokens while preserving client registrations', async t => {
  const proxy = await platform()
  t.after(() => proxy.dispose())
  const db = proxy.env.ACCOUNTS
  for (const file of ['0001_accounts.sql', '0002_sync.sql', '0003_oauth.sql', '0004_lesson_drafts.sql']) {
    await migrate(db, file)
  }
  const owner = await signIn(db, 'legacy@example.org', undefined)
  await db.batch([
    db.prepare('INSERT INTO oauth_clients VALUES (?, ?, ?, 1, unixepoch())').bind('client', host, JSON.stringify([redirect])),
    db.prepare('INSERT INTO oauth_requests VALUES (?, ?, ?, ?, ?, ?, unixepoch() + 60)')
      .bind('request', 'browser', 'client', redirect, pkce, state),
    db.prepare(`
      INSERT INTO oauth_connections
      VALUES ('pending', ?1, 'client', ?2, ?3, ?4, 'code', NULL, NULL, NULL, unixepoch(), unixepoch() + 60),
             ('live', ?1, 'client', ?2, ?3, ?4, 'used', 'access', unixepoch() + 60, 'refresh', unixepoch(), unixepoch() + 60)
    `).bind(owner.account.id, resource, redirect, pkce),
  ])
  await migrate(db, '0005_library_access.sql')
  assert.equal(await db.prepare('SELECT library_access FROM oauth_requests').first('library_access'), 0)
  assert.equal(await db.prepare('SELECT SUM(library_access) AS total FROM oauth_connections').first('total'), 0)
  assert.equal(await db.prepare('SELECT id FROM oauth_clients').first('id'), 'client')
})

test('browser binding, session, same origin, account check, exact decision and one-time consumption are required', async () => {
  const declined = await start()
  const params = await consent(declined, false)
  assert.equal(params.get('error'), 'access_denied')
  assert.equal(params.has('code'), false)
  assert.equal((await browser(declined.path, alice, declined.cookie, { allow: true, libraryAccess: true })).status, 404)

  const info = await start()
  assert.equal((await request(info.path)).status, 401)
  assert.equal((await browser(info.path, alice)).status, 404)
  assert.equal((await browser(info.path, alice, info.cookie, undefined, { 'X-Glean-Account': bob.account.id })).status, 403)
  assert.equal((await browser(info.path, alice, info.cookie, { allow: true, libraryAccess: true, accountId: bob.account.id })).status, 403)
  assert.equal((await browser(info.path, alice, info.cookie, { allow: 'false' })).status, 400)
  assert.equal((await browser(info.path, alice, info.cookie, { allow: true, libraryAccess: true }, { Origin: 'https://other.example' })).status, 403)
  assert.equal((await browser(info.path, alice, info.cookie, { allow: true, libraryAccess: true }, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await browser(info.path, alice, info.cookie, { allow: true, libraryAccess: true, text: 'x'.repeat(2200) })).status, 413)
  const attempts = await Promise.all([1, 2].map(() => browser(info.path, alice, info.cookie, { allow: true, libraryAccess: true })))
  assert.deepEqual(attempts.map(x => x.status).sort(), [200, 404])
  assert.equal((await browser(info.path, alice, info.cookie)).status, 404)
  const expiring = await start()
  await env.ACCOUNTS.prepare('UPDATE oauth_requests SET expires_at = 0').run()
  assert.equal((await browser(expiring.path, alice, expiring.cookie, { allow: true, libraryAccess: true })).status, 404)
  const stale = await start()
  await env.ACCOUNTS.prepare('DELETE FROM sessions').run()
  assert.equal((await browser(stale.path, alice, stale.cookie, { allow: true, libraryAccess: true })).status, 401)
})

test('token exchange binds code, resource, client, exact redirect and S256 proof to a single grant', async () => {
  const input = await grant()
  for (const [key, invalid] of Object.entries({
    code: 'f'.repeat(64), resource: host + '/api/sync', scope: 'library:read', client_id: await client(),
    redirect_uri: 'http://localhost:1234/', code_verifier: 'Y'.repeat(43), client_secret: 'x',
  })) assert.equal((await form({ ...input, [key]: invalid })).status, 400)
  const token = await exchange(input)
  assert.equal(await access(token.access_token), alice.account.id)
  assert.equal(await access(token.access_token, 'http://localhost:5173'), null)
  for (const invalid of [input.code, alice.token, token.refresh_token!, '']) assert.equal(await access(invalid), null)
  const row = await env.ACCOUNTS.prepare('SELECT * FROM oauth_connections').first()
  for (const value of [input.code, token.access_token, token.refresh_token, alice.account.email, input.code_verifier]) {
    assert.ok(!Object.values(row!).includes(value))
  }
  assert.equal((await form(input)).status, 400)
  assert.equal(await access(token.access_token), null)
  const race = await grant()
  const attempted = await Promise.all([form(race), form(race)])
  assert.deepEqual(attempted.map(r => r.status).sort(), [200, 400])
})

test('refresh rotates both tokens and an old refresh replay revokes only its own connection', async () => {
  const input = await grant()
  const token = await exchange(input)
  const other = await exchange(await grant())
  const first = refresh(input.client_id, token.refresh_token!)
  assert.equal((await form({ ...first, client_id: await client() })).status, 400)
  const second = await exchange(first)
  assert.notEqual(second.refresh_token, token.refresh_token)
  assert.equal(await access(token.access_token), null)
  const latest = await exchange(refresh(input.client_id, second.refresh_token!))
  assert.equal(await access(latest.access_token), alice.account.id)
  assert.equal((await form(first)).status, 400)
  assert.equal(await access(latest.access_token), null)
  assert.equal((await form(refresh(input.client_id, latest.refresh_token!))).status, 400)
  assert.equal(await access(other.access_token), alice.account.id)
  const count = await env.ACCOUNTS.prepare('SELECT count(*) n FROM oauth_spent').first('n')
  assert.equal(count, 0)
})

test('OAuth 2.1 exchange can omit the redirect and a late refresh cannot extend the lifetime of the grant', async () => {
  const { redirect_uri, ...input } = await grant()
  assert.ok(redirect_uri)
  const token = await exchange(input)
  assert.equal(token.expires_in, 3600)
  await env.ACCOUNTS.prepare('UPDATE oauth_connections SET created_at = unixepoch() - ? + 60').bind(180 * 86400).run()
  const rotated = await exchange(refresh(input.client_id, token.refresh_token!))
  assert.ok(rotated.expires_in > 0 && rotated.expires_in <= 60)
})

test('connection lists and revocation stay in one account. An OAuth client can relinquish its own grant', async () => {
  const input = await grant()
  const token = await exchange(input)
  const path = '/api/connections'
  assert.equal((await request(path)).status, 401)
  assert.deepEqual(await (await browser(path, bob)).json(), { connections: [] })
  const { connections } = await (await browser(path, alice)).json() as { connections: { id: string; createdAt: number }[] }
  const record = connections[0]!
  assert.ok(Math.abs(record.createdAt - Date.now()) < 60_000)
  assert.deepEqual(record, {
    id: record.id, client: 'ChatGPT', createdAt: record.createdAt, redirectOrigin: 'https://chatgpt.com', libraryAccess: true,
  })
  const revokePath = path + '/' + record.id + '/revoke'
  assert.equal((await browser(revokePath, alice, '', { accountId: bob.account.id })).status, 403)
  assert.equal((await browser(revokePath, bob, '', {})).status, 200)
  assert.equal(await access(token.access_token), alice.account.id)
  assert.equal((await browser(revokePath, alice, '', {})).status, 200)
  assert.equal(await access(token.access_token), null)
  assert.equal((await form(refresh(input.client_id, token.refresh_token!))).status, 400)
  const next = await grant()
  const linked = await exchange(next)
  const data = { token: linked.refresh_token!, client_id: next.client_id }
  assert.equal((await form({ ...data, client_id: input.client_id }, 'revoke')).status, 200)
  assert.equal(await access(linked.access_token), alice.account.id)
  assert.equal((await form(data, 'revoke')).status, 200)
  assert.equal(await access(linked.access_token), null)
  assert.equal((await form(data, 'revoke')).status, 200)
})

test('expiry closes pending grants, access and refresh independently. Code-only clients get no refresh token', async () => {
  const db = env.ACCOUNTS
  const expired = await grant()
  await db.prepare('UPDATE oauth_connections SET expires_at = 0').run()
  assert.equal((await form(expired)).status, 400)
  const single = await exchange(await grant({ grant_types: ['authorization_code'] }))
  assert.equal(single.refresh_token, undefined)
  const input = await grant()
  const token = await exchange(input)
  await db.prepare('UPDATE oauth_connections SET access_until = 0').run()
  assert.equal(await access(token.access_token), null)
  const renewed = await exchange(refresh(input.client_id, token.refresh_token!))
  assert.equal(await access(renewed.access_token), alice.account.id)
  await db.prepare('UPDATE oauth_connections SET expires_at = 0').run()
  assert.equal(await access(renewed.access_token), null)
  assert.equal((await form(refresh(input.client_id, renewed.refresh_token!))).status, 400)
})

test('registration and token grants bound request bodies, limiter, host and Origin', async () => {
  for (const endpoint of ['/api/oauth/register', '/api/oauth/token', '/api/oauth/revoke']) {
    const init = { method: 'POST', body: 'x'.repeat(8193) }
    assert.equal((await request(endpoint, init)).status, 413)
    assert.equal((await request(endpoint, init, 'https://example.org')).status, 403)
    assert.equal((await request(endpoint, { ...init, headers: { Origin: 'https://example.org' } })).status, 403)
    assert.equal((await request(endpoint, init, host, { ...env, AUTH_LIMIT: { async limit() { return { success: false } } } })).status, 429)
  }
})
