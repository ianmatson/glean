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
const scope = 'lessons:draft'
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

before(async () => {
  const proxy = await getPlatformProxy<Env['Bindings']>({
    configPath: 'wrangler.jsonc', remoteBindings: false, persist: false, envFiles: [],
  })
  close = proxy.dispose
  const db = proxy.env.ACCOUNTS
  for (const file of (await readdir('migrations')).filter(name => name.endsWith('.sql')).sort()) {
    const sql = await readFile('migrations/' + file, 'utf8')
    await db.batch(unstable_splitSqlQuery(sql).map(statement => db.prepare(statement)))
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
    response_type: 'code', client_id: id, resource, scope, redirect_uri: redirect, state,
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
  const response = await browser(info.path, alice, info.cookie, { allow })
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

test('MCP discovery identifies one audience, issuer, PKCE method and draft-only scope', async () => {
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
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256'])
  assert.deepEqual(meta.token_endpoint_auth_methods_supported, ['none'])
  assert.equal((await request(path, {}, 'https://elsewhere.example')).status, 403)
})

test('registration accepts known callbacks and loopback only. The consent label comes from the registered URI', async () => {
  for (const [callback, label] of [
    [redirect, 'ChatGPT'], ['https://chatgpt.com/connector/oauth/ab_c-12', 'ChatGPT'],
    ['https://claude.ai/api/mcp/auth_callback', 'Claude'], ['http://127.0.0.1:12345/callback', 'Local app'],
    ['http://localhost:4321/complete', 'Local app'],
  ] as const) {
    const info = await start({}, callback)
    const response = await browser(info.path, alice, info.cookie)
    assert.deepEqual(await response.json(), { client: label, redirectOrigin: new URL(callback).origin })
    const params = await consent(info, false)
    assert.equal(params.get('error'), 'access_denied')
    assert.equal(params.has('code'), false)
    assert.equal((await browser(info.path, alice, info.cookie, { allow: true })).status, 404)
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

test('browser binding, session, same origin, account check, exact decision and one-time consumption are required', async () => {
  const info = await start()
  assert.equal((await request(info.path)).status, 401)
  assert.equal((await browser(info.path, alice)).status, 404)
  assert.equal((await browser(info.path, alice, info.cookie, undefined, { 'X-Glean-Account': bob.account.id })).status, 403)
  assert.equal((await browser(info.path, alice, info.cookie, { allow: true, accountId: bob.account.id })).status, 403)
  assert.equal((await browser(info.path, alice, info.cookie, { allow: 'false' })).status, 400)
  assert.equal((await browser(info.path, alice, info.cookie, { allow: true }, { Origin: 'https://other.example' })).status, 403)
  assert.equal((await browser(info.path, alice, info.cookie, { allow: true }, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await browser(info.path, alice, info.cookie, { allow: true, text: 'x'.repeat(2200) })).status, 413)
  const attempts = await Promise.all([1, 2].map(() => browser(info.path, alice, info.cookie, { allow: true })))
  assert.deepEqual(attempts.map(x => x.status).sort(), [200, 404])
  assert.equal((await browser(info.path, alice, info.cookie)).status, 404)
  const expiring = await start()
  await env.ACCOUNTS.prepare('UPDATE oauth_requests SET expires_at = 0').run()
  assert.equal((await browser(expiring.path, alice, expiring.cookie, { allow: true })).status, 404)
  const stale = await start()
  await env.ACCOUNTS.prepare('DELETE FROM sessions').run()
  assert.equal((await browser(stale.path, alice, stale.cookie, { allow: true })).status, 401)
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
  assert.deepEqual(record, { id: record.id, client: 'ChatGPT', createdAt: record.createdAt, redirectOrigin: 'https://chatgpt.com' })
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
