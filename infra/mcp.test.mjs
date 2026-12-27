import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Client, StreamableHTTPClientTransport, UnauthorizedError } from '@modelcontextprotocol/client'
import { isolatedApp } from './local-app.mjs'

const identity = { name: 'Glean integration test', version: '1.0.0' }
const entry = { cue: 'A cup', expression: 'taza', note: 'Ask for another example.' }
const proposal = { language: 'Spanish', level: 'words', title: 'Kitchen', entries: [entry, { cue: 'A lid' }] }
const cookie = response => response.headers.getSetCookie().map(header => header.split(';')[0]).filter(pair => !pair.endsWith('=')).join('; ')

// The SDK discovers the issuer, registers a public client, produces the
// challenge and exchanges its verifier. Only the browser consent is simulated.
test('a remote MCP client proposes a lesson for a signed-in learner and can be disconnected', async t => {
  const { url, call, code } = await isolatedApp(t)
  const endpoint = new URL('/api/mcp', url)
  const redirectUrl = 'http://127.0.0.1:49152/callback'
  let info, tokens, verifier, start, discovery
  const provider = {
    redirectUrl,
    clientMetadata: {
      client_name: 'Glean test', redirect_uris: [redirectUrl], token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    },
    state: () => 'glean-test',
    clientInformation: () => info, saveClientInformation: value => { info = value },
    tokens: () => tokens, saveTokens: value => { tokens = value },
    codeVerifier: () => verifier, saveCodeVerifier: value => { verifier = value },
    redirectToAuthorization: value => { start = value },
    discoveryState: () => discovery, saveDiscoveryState: value => { discovery = value },
  }
  const transport = new StreamableHTTPClientTransport(endpoint, { authProvider: provider })
  await assert.rejects(new Client(identity).connect(transport), UnauthorizedError)
  assert.equal(start.origin, url.origin)
  assert.equal(start.searchParams.get('resource'), endpoint.href)
  assert.equal(start.searchParams.get('code_challenge_method'), 'S256')
  const request = await fetch(start, { redirect: 'manual' })
  assert.equal(request.status, 302)
  const location = new URL(request.headers.get('location'), url)
  assert.equal(location.origin, url.origin)
  assert.match(location.hash, /^#\/connect\/[a-f0-9]{64}$/)

  const email = 'draft@example.org'
  const sent = await call('code', '', { email })
  const signIn = await call('verify', cookie(sent), { email, code: await code() })
  const { account } = await signIn.json()
  const browser = (path, data) => fetch(new URL('/api/' + path, url), {
    method: data ? 'POST' : 'GET', redirect: 'error',
    headers: {
      Cookie: cookie(request) + '; ' + cookie(signIn), Origin: url.origin,
      'X-Glean-Account': account.id, 'Content-Type': 'application/json',
    }, body: data ? JSON.stringify({ ...data, accountId: account.id }) : undefined,
  })
  const consent = 'connections/requests/' + location.hash.split('/').at(-1)
  assert.equal((await (await browser(consent)).json()).redirectOrigin, new URL(redirectUrl).origin)
  const decision = await browser(consent, { allow: true })
  const result = new URL((await decision.json()).redirect)
  assert.equal(result.origin + result.pathname, redirectUrl)
  assert.equal(result.searchParams.get('state'), 'glean-test')
  assert.equal(result.searchParams.get('iss'), url.origin)
  await transport.finishAuth(result.searchParams)
  assert.equal(tokens.scope, 'lessons:draft')

  const connect = async options => {
    const client = new Client(identity, options)
    t.after(() => client.close())
    await client.connect(new StreamableHTTPClientTransport(endpoint, { authProvider: provider }))
    return client
  }
  const client = await connect()
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(tool => tool.name), ['draft_lesson'])
  assert.equal(tools[0].annotations.readOnlyHint, false)
  assert.deepEqual(tools[0]._meta.securitySchemes, [{ type: 'oauth2', scopes: ['lessons:draft'] }])
  assert.equal((await client.listPrompts()).prompts.length, 3)
  const prompt = await client.getPrompt({ name: 'prepare_routine' })
  assert.match(prompt.messages[0].content.text, /steps?|action/)
  const draft = async (who, args) => who.callTool({ name: 'draft_lesson', arguments: args })
  // Even a valid grant can't ask for recordings, read a review link, or
  // provide a speaker check, a lesson ID, markup fields, or an owner.
  const authorization = { Authorization: 'Bearer ' + tokens.access_token }
  for (const path of ['/api/drafts', '/api/connections', '/api/sync/head']) {
    const response = await fetch(new URL(path, url), { headers: authorization })
    assert.equal(response.status, 401)
    await response.body?.cancel()
  }
  for (const invalid of [
    { accountId: 'other' }, { level: 'stories' }, { entries: [] }, { entries: Array(101).fill(entry) },
    { entries: [{ cue: '  ' }] }, { entries: [{ ...entry, checked: true }] }, { entries: [{ ...entry, media: 'x' }] },
  ]) {
    const refused = await draft(client, { ...proposal, ...invalid })
    assert.equal(refused.isError, true)
  }
  assert.deepEqual(await (await browser('drafts')).json(), { drafts: [] })
  const sentToGlean = await draft(client, proposal)
  assert.equal(sentToGlean.isError, undefined, JSON.stringify(sentToGlean.content))
  assert.equal(sentToGlean.structuredContent.count, 2)
  const link = new URL(sentToGlean.structuredContent.reviewUrl)
  assert.equal(link.origin, url.origin)
  assert.match(link.hash, /^#\/draft\/[0-9a-f-]{36}$/)
  assert.ok(!JSON.stringify(sentToGlean).includes(account.id))
  assert.ok(!JSON.stringify(sentToGlean).includes(email))
  const id = link.hash.split('/').at(-1)
  const path = 'drafts/' + id
  const { drafts } = await (await browser('drafts')).json()
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].count, 2)
  assert.equal(drafts[0].id, id)
  const review = (await (await browser(path)).json()).draft
  assert.deepEqual(review.entries, [entry, { cue: 'A lid', expression: '', note: '' }])
  assert.equal(review.expiresAt - review.createdAt, 7 * 86400_000)

  const modern = await connect({ versionNegotiation: { mode: { pin: '2026-07-28' } } })
  const retry = await draft(modern, proposal)
  assert.deepEqual(retry.structuredContent, sentToGlean.structuredContent)
  const lease = crypto.randomUUID()
  assert.equal((await browser(path + '/claim', { lease })).status, 200)
  assert.equal((await browser(path + '/finish', { lease })).status, 200)
  assert.deepEqual(await (await browser('drafts')).json(), { drafts: [] })
  assert.deepEqual(await (await browser(path)).json(), { draft: null })
  assert.deepEqual((await draft(client, proposal)).structuredContent, sentToGlean.structuredContent)
  assert.deepEqual(await (await browser('drafts')).json(), { drafts: [] })
  // Exercise the advertised upper bound with an oral routine, preserving
  // order and accents exactly even without a written answer on any step.
  const steps = Array.from({ length: 100 }, (_, i) => ({
    cue: 'Step ' + (i + 1), note: 'Ask about a, á and a\u0301.',
  }))
  const routine = await draft(modern, { ...proposal, title: 'Another session', level: 'routines', entries: steps })
  assert.equal(routine.structuredContent.count, steps.length)
  const pending = 'drafts/' + new URL(routine.structuredContent.reviewUrl).hash.split('/').at(-1)
  const { draft: saved } = await (await browser(pending)).json()
  assert.equal(saved.level, 'routines')
  assert.deepEqual(saved.entries, steps.map(step => ({ ...step, expression: '' })))
  assert.equal((await browser(pending + '/discard', {})).status, 200)
  const { connections } = await (await browser('connections')).json()
  assert.equal(connections.length, 1)
  assert.equal((await browser('connections/' + connections[0].id + '/revoke', {})).status, 200)
  const rejected = await fetch(endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + tokens.access_token } })
  assert.equal(rejected.status, 401)
})
