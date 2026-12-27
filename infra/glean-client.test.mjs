import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { connectGlean, listLibrary } from '../examples/glean.mjs'
import { isolatedApp } from './local-app.mjs'

const cookie = response => response.headers.getSetCookie().map(header => header.split(';')[0])
  .filter(pair => !pair.endsWith('=')).join('; ')

test('the example follows language and lesson pages without mixing revisions', async () => {
  let revision = 4
  const client = {
    async call(name, { offset, languageId }) {
      const nextOffset = offset === 0 ? 1 : null
      if (name === 'get_library') return { revision: 4, languages: [{ id: offset }], nextOffset }
      return { revision, lessons: [{ title: languageId + '-' + offset }], nextOffset }
    },
  }
  const { languages } = await listLibrary(client)
  assert.deepEqual(languages.flatMap(row => row.lessons.map(item => item.title)), ['0-0', '0-1', '1-0', '1-1'])
  revision++
  await assert.rejects(listLibrary(client), /library changed/)
})

test('the Glean example signs in over loopback, reads and edits with revisions, and disconnects', async t => {
  const { url, call, code } = await isolatedApp(t)
  const email = 'local-example@example.org'
  const sent = await call('code', '', { email })
  const signedIn = await call('verify', cookie(sent), { email, code: await code() })
  const { account } = await signedIn.json()
  const headers = {
    Origin: url.origin, 'Content-Type': 'application/json', Cookie: cookie(signedIn), 'X-Glean-Account': account.id,
  }
  const connections = async () => (await (await fetch(new URL('/api/connections', url), { headers })).json()).connections
  const states = new Set()
  let callback

  // Only the person approving or declining is simulated. Exercise the real
  // HTTP callback, SDK discovery, token exchange and Worker storage.
  const authorize = allow => async start => {
    assert.equal(start.origin, url.origin)
    assert.equal(start.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(start.searchParams.get('scope'), 'library:manage')
    const state = start.searchParams.get('state')
    assert.ok(state && !states.has(state))
    states.add(state)
    callback = new URL(start.searchParams.get('redirect_uri'))
    assert.match(callback.href, /^http:\/\/127\.0\.0\.1:\d+\/callback$/)
    const request = await fetch(start, { redirect: 'manual' })
    assert.equal(request.status, 302)
    const location = new URL(request.headers.get('location'), url)
    assert.match(location.hash, /^#\/connect\/[a-f0-9]{64}$/)
    const path = new URL('/api/connections/requests/' + location.hash.split('/').at(-1), url)
    const consent = { ...headers, Cookie: cookie(request) + '; ' + cookie(signedIn) }
    const grant = await (await fetch(path, { headers: consent })).json()
    assert.equal(grant.libraryAccess, true)
    assert.equal(grant.redirectOrigin, callback.origin)
    const response = await fetch(path, {
      method: 'POST', headers: consent, body: JSON.stringify({ accountId: account.id, allow, libraryAccess: true }),
    })
    const redirect = new URL((await response.json()).redirect)
    assert.equal(redirect.origin + redirect.pathname, callback.href)
    for (const key of ['state', 'iss']) {
      const wrong = new URL(redirect)
      wrong.searchParams.set(key, 'wrong')
      assert.equal((await fetch(wrong)).status, 400)
    }
    assert.equal((await fetch(redirect)).status, 200)
  }
  await assert.rejects(connectGlean({ origin: url, authorize: authorize(false) }), /declined/)
  assert.deepEqual(await connections(), [])
  const glean = await connectGlean({ origin: url, authorize: authorize(true) })
  try {
    await assert.rejects(fetch(callback), /fetch failed/)
    assert.equal((await connections()).length, 1)
    assert.ok((await glean.tools()).some(tool => tool.name === 'get_library'))
    const empty = await glean.call('get_library')
    assert.deepEqual(empty.languages, [])
    assert.equal(await glean.revision(), empty.revision)
    const args = { name: 'Example language' }
    await assert.rejects(glean.write('create_language', args), /expectedRevision/)
    const saved = await glean.write('create_language', args, empty.revision)
    await assert.rejects(glean.write('create_language', { name: 'Stale edit' }, empty.revision), {
      code: 'conflict', currentRevision: saved.revision,
    })
    const library = await glean.call('get_library')
    assert.deepEqual(library.languages.map(row => row.name), [args.name])
    const languageId = library.languages[0].id
    const lesson = await glean.write('create_lesson', { languageId, title: 'Kitchen', level: 'words' }, library.revision)
    const page = await listLibrary(glean)
    assert.deepEqual(page.languages[0].lessons.map(row => row.title), ['Kitchen'])
    assert.equal(lesson.revision, await glean.revision())
    const data = await readFile('apps/app/public/icon-180.png', 'base64')
    const { mediaId } = await glean.write('attach_media', { lessonId: lesson.lesson.id, data, type: 'image/png' }, lesson.revision)
    const { attachment } = await glean.call('read_media', { mediaId, inline: true })
    assert.deepEqual(attachment, { type: 'image', mimeType: 'image/png', data })
  } finally {
    await glean.close()
  }
  assert.deepEqual(await connections(), [])
})
