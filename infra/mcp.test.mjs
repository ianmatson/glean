import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { test } from 'node:test'
import { Client, StreamableHTTPClientTransport, UnauthorizedError } from '@modelcontextprotocol/client'
import { isolatedApp } from './local-app.mjs'

const identity = { name: 'Glean integration test', version: '1.0.0' }
const entry = { cue: 'A cup', expression: 'taza', note: 'Ask for another example.' }
const proposal = { language: 'Spanish', level: 'words', title: 'Kitchen', entries: [entry, { cue: 'A lid' }] }
const cookie = response => response.headers.getSetCookie().map(header => header.split(';')[0]).filter(pair => !pair.endsWith('=')).join('; ')

// The SDK discovers the issuer, registers a public client, produces the
// challenge and exchanges its verifier. Only the browser consent is simulated.
test('MCP supports full library, practice, media, drafts, browser sync and disconnection', async t => {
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
  const device = crypto.randomUUID()
  const browser = (path, data) => fetch(new URL('/api/' + path, url), {
    method: data ? 'POST' : 'GET', redirect: 'error',
    headers: {
      Cookie: cookie(request) + '; ' + cookie(signIn), Origin: url.origin,
      'X-Glean-Device': device, 'X-Glean-Account': account.id, 'Content-Type': 'application/json',
    }, body: data ? JSON.stringify({ ...data, accountId: account.id }) : undefined,
  })
  const consent = 'connections/requests/' + location.hash.split('/').at(-1)
  assert.equal((await (await browser(consent)).json()).redirectOrigin, new URL(redirectUrl).origin)
  assert.equal((await browser(consent, { allow: true })).status, 400)
  const decision = await browser(consent, { allow: true, libraryAccess: true })
  const result = new URL((await decision.json()).redirect)
  assert.equal(result.origin + result.pathname, redirectUrl)
  assert.equal(result.searchParams.get('state'), 'glean-test')
  assert.equal(result.searchParams.get('iss'), url.origin)
  await transport.finishAuth(result.searchParams)
  assert.equal(tokens.scope, 'library:manage')

  const connect = async options => {
    const client = new Client(identity, options)
    t.after(() => client.close())
    await client.connect(new StreamableHTTPClientTransport(endpoint, { authProvider: provider }))
    return client
  }
  const client = await connect()
  const { tools } = await client.listTools()
  const directory = new Map(tools.map(t => [t.name, t]))
  for (const tool of tools) {
    assert.deepEqual(tool._meta.securitySchemes, [{ type: 'oauth2', scopes: ['library:manage'] }])
    if (!tool.annotations.readOnlyHint && !['draft_lesson', 'stage_media_part', 'discard_draft'].includes(tool.name)) {
      assert.ok(tool.inputSchema.required.includes('expectedRevision'), tool.name)
    }
  }
  assert.equal(directory.get('get_library').annotations.readOnlyHint, true)
  assert.equal(directory.get('delete_from_library').annotations.destructiveHint, true)
  assert.ok((await client.listPrompts()).prompts.some(p => p.name === 'daily_review'))
  const prompt = await client.getPrompt({ name: 'prepare_routine' })
  assert.match(prompt.messages[0].content.text, /steps?|action/)
  const draft = async (who, args) => who.callTool({ name: 'draft_lesson', arguments: args })
  // A connection operates through MCP. The browser session remains separate.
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
  // Direct workflow. No browser approval round-trip per lesson or edit.
  const invoke = async (name, args = {}) => {
    const response = await modern.callTool({ name, arguments: args })
    assert.equal(response.isError, undefined, name + ' ' + response.content[0].text.slice(0, 300))
    return response.structuredContent
  }
  let revision = (await invoke('get_library')).revision
  assert.equal(revision, 0)
  const write = async (name, args) => {
    const result = await invoke(name, { ...args, expectedRevision: revision })
    assert.equal(result.revision, revision + 1)
    revision = result.revision
    return result
  }
  for (const bad of [proposal, { ...proposal, expectedRevision: 0, accountId: 'someone-else' }]) {
    assert.equal((await client.callTool({ name: 'create_lesson', arguments: bad })).isError, true)
  }
  const created = await write('create_lesson', proposal)
  const [itemId, other] = created.itemIds
  const { languageId, id: lessonId } = created.lesson
  assert.equal((await invoke('get_lesson', { lessonId, limit: 1 })).nextOffset, 1)
  assert.equal((await invoke('get_lesson', { lessonId, offset: 1 })).items[0].id, other)
  const data = await readFile('apps/app/public/table/glass.wav', 'base64')
  const part = await invoke('stage_media_part', { data })
  const { clipId } = await write('attach_media', { itemId, type: 'audio/wav', hashes: [part.hash] })
  assert.equal((await invoke('read_media', { clipId })).data, data)
  const inline = await client.callTool({ name: 'read_media', arguments: { clipId, inline: true } })
  assert.equal(inline.content[1].type, 'audio')
  assert.equal(inline.content[1].data, data)
  const { queue } = await invoke('get_recall_queue', { languageId })
  assert.equal(queue.length, 1)
  assert.equal(queue[0].prompt.itemId, itemId)
  await write('grade_recall', { prompt: queue[0].prompt, grade: 'good' })
  const quiz = await invoke('get_quiz_round', { languageId, answers: 'words' })
  assert.equal(quiz.questions[0].targetId, itemId)
  await write('record_quiz', { itemId, right: false })
  assert.equal((await invoke('get_progress', { languageId })).quiz.missed, 1)
  assert.equal((await invoke('export_examples', { checkedOnly: true })).total, 0)
  await write('record_speaker_check', { itemId, exactText: entry.expression, confirmedBySpeaker: true })
  const example = (await invoke('export_examples', { checkedOnly: true, recordedOnly: true })).examples[0]
  assert.equal(example.preferredClipId, clipId)
  assert.ok(!('recall' in example))
  const badBatch = await client.callTool({ name: 'update_items', arguments: {
    expectedRevision: revision, edits: [{ itemId, expression: 'oops' }, { itemId: other, mainClipId: clipId }],
  } })
  assert.equal(badBatch.isError, true)
  assert.equal((await invoke('get_item', { itemId })).item.checked.text, entry.expression)
  await write('update_items', { edits: [{ itemId, expression: 'correction', flagged: true }] })
  assert.equal((await invoke('search_library', { missed: true, checked: false, query: 'Correct' })).items[0].id, itemId)

  // What a second signed-in device actually downloads, including history and media.
  const head = await (await browser('sync/head')).json()
  assert.equal(head.revision, revision)
  const block = async hash => Buffer.from(await (await browser('sync/blocks/' + hash)).arrayBuffer())
  const manifest = JSON.parse(gunzipSync(Buffer.concat(await Promise.all(head.parts.map(block)))))
  const item = manifest.rows.items.find(i => i.id === itemId)
  assert.equal(item.checked, null)
  assert.equal(item.recall[0].grade, 'good')
  assert.equal(item.missed, 1)
  assert.equal(item.mainClipId, clipId)
  assert.equal((await block(manifest.files[0].hashes[0])).toString('base64'), data)

  const storage = await invoke('get_storage_usage')
  assert.equal(storage.library.limitBytes, 5 * 1024 ** 3)
  assert.ok(storage.library.usedBytes > 0)
  assert.equal(storage.library.warning, null)
  assert.equal(storage.models.totalBytes, 0)
  assert.equal(storage.revision, revision)

  const story = await write('create_lesson', { languageId, title: 'Story', level: 'stories' })
  const telling = await write('add_story', { lessonId: story.lesson.id, lines: [{ text: 'Una taza.', at: 0 }] })
  const lineId = telling.lines[0].id
  const kept = await write('save_story_word', { itemId: telling.itemId, lineId, phrase: 'taza', cue: 'Cup' })
  await write('edit_transcript', { itemId: telling.itemId, edits: [{ op: 'edit', lineId, text: 'Una taza grande.' }] })
  assert.equal((await invoke('get_item', { itemId: kept.itemId })).item.origin.context, 'Una taza.')
  const deleted = await write('delete_from_library', { kind: 'language', id: languageId })
  assert.equal(deleted.removed.files, 1)
  assert.deepEqual((await invoke('get_library')).languages, [])
  assert.equal((await client.callTool({ name: 'read_media', arguments: { clipId } })).isError, true)
  // The web inbox and a custom review screen race on the same proposal.
  const pendingDraft = await invoke('draft_lesson', { ...proposal, title: 'Tea' })
  const draftId = pendingDraft.draftId
  assert.equal((await invoke('list_drafts')).drafts[0].id, draftId)
  assert.equal((await invoke('get_draft', { draftId })).draft.entries.length, 2)
  const reviewPath = 'drafts/' + draftId
  assert.equal((await browser(reviewPath + '/claim', { lease })).status, 200)
  const competing = await client.callTool({ name: 'save_draft', arguments: { draftId, expectedRevision: revision } })
  assert.equal(competing.isError, true)
  assert.equal((await invoke('get_revision')).revision, revision)
  assert.equal((await browser(reviewPath + '/release', { lease })).status, 200)
  const approved = await write('save_draft', { draftId, title: 'Tea time' })
  assert.equal(approved.lesson.id, draftId)
  assert.equal(approved.lesson.languageId, 'mcp-' + draftId)
  assert.equal(approved.lesson.title, 'Tea time')
  assert.equal((await (await browser(reviewPath)).json()).draft, null)
  assert.equal((await invoke('list_drafts')).drafts.length, 0)
  const more = await invoke('draft_lesson', { ...proposal, title: 'Cups' })
  const target = { draftId: more.draftId, languageId: approved.lesson.languageId }
  assert.deepEqual((await invoke('get_draft', target)).possibleRepeats, [true, true])
  await invoke('discard_draft', { draftId: more.draftId })
  assert.deepEqual(await (await browser('drafts')).json(), { drafts: [] })

  const { connections } = await (await browser('connections')).json()
  assert.equal(connections.length, 1)
  assert.equal((await browser('connections/' + connections[0].id + '/revoke', {})).status, 200)
  const rejected = await fetch(endpoint, { method: 'POST', headers: { Authorization: 'Bearer ' + tokens.access_token } })
  assert.equal(rejected.status, 401)
})
