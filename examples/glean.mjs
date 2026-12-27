// Run with Node 24+ from the repo root: node examples/glean.mjs
// Import connectGlean in the Node process behind a custom interface.
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { Client, StreamableHTTPClientTransport, UnauthorizedError } from '@modelcontextprotocol/client'

const identity = { name: 'glean-example', version: '1.0.0' }
const showLink = url => console.error('Open this link on this computer to connect Glean.\n' + url.href)

async function signIn(endpoint, authorize) {
  const state = randomBytes(32).toString('base64url')
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const callback = new URL(`http://127.0.0.1:${server.address().port}/callback`)
  let info, tokens, verifier, start, discovery, timer
  const provider = {
    redirectUrl: callback.href,
    clientMetadata: {
      client_name: identity.name, redirect_uris: [callback.href], token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: 'library:manage',
    },
    state: () => state,
    clientInformation: () => info, saveClientInformation: value => { info = value },
    tokens: () => tokens, saveTokens: value => { tokens = value },
    codeVerifier: () => verifier, saveCodeVerifier: value => { verifier = value },
    discoveryState: () => discovery, saveDiscoveryState: value => { discovery = value },
    redirectToAuthorization: url => { start = url },
  }

  // Discovery, dynamic registration, PKCE and token exchange all use the SDK.
  const transport = new StreamableHTTPClientTransport(endpoint, { authProvider: provider })
  try {
    try {
      await new Client(identity).connect(transport)
    } catch (error) {
      if (!(error instanceof UnauthorizedError)) throw error
    }
    if (start?.origin !== endpoint.origin) throw new Error('Expected Glean to request sign-in.')
    const reply = Promise.withResolvers()
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Glean sign-in timed out.')), 5 * 60_000)
    })
    server.on('request', (req, res) => {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Referrer-Policy', 'no-referrer')
      const params = new URLSearchParams(req.url.slice('/callback?'.length))
      if (req.method !== 'GET' || req.headers.host !== callback.host || !req.url.startsWith('/callback?')
        || new Set(params.keys()).size !== params.size || params.get('state') !== state
        || params.get('iss') !== endpoint.origin || !(params.get('code') || params.get('error'))) {
        res.writeHead(400).end('Invalid Glean callback.')
        return
      }
      const denied = params.has('error')
      res.end(denied ? 'Connection declined.' : 'Return to your terminal. You can close this tab.', () => {
        reply.resolve(params)
      })
    })
    const [params] = await Promise.race([Promise.all([reply.promise, authorize(start)]), timeout])
    if (params.has('error')) throw new Error('Glean connection declined.')
    await transport.finishAuth(params)
    return provider
  } finally {
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
    await transport.close()
  }
}

export async function connectGlean({ origin = 'https://app.glean.ianm.app', authorize = showLink } = {}) {
  const endpoint = new URL('/api/mcp', origin)
  const provider = await signIn(endpoint, authorize)
  const client = new Client(identity)

  async function call(name, args = {}) {
    const { structuredContent: data, content, isError } = await client.callTool({ name, arguments: args })
    if (isError || !data) {
      throw Object.assign(new Error(data?.message ?? content[0]?.text ?? 'Glean tool failed.'), {
        code: data?.error, currentRevision: data?.currentRevision,
      })
    }
    const attachment = content.find(item => item.type === 'image' || item.type === 'audio')
    return attachment ? { ...data, attachment } : data
  }

  // Use the revision the person saw. On conflict, reload and reconcile the
  // edit with them. Retrying automatically could overwrite someone else's work.
  async function write(name, args, expectedRevision) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new TypeError('Supply expectedRevision.')
    return call(name, { ...args, expectedRevision })
  }

  async function close() {
    await client.close()
    const tokens = provider.tokens()
    if (!tokens) return
    const response = await fetch(new URL('/api/oauth/revoke', endpoint), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({
        client_id: provider.clientInformation().client_id, token: tokens.refresh_token ?? tokens.access_token,
      }),
    })
    if (!response.ok) throw new Error('Disconnect this app in Glean settings.')
    provider.saveTokens(undefined)
  }
  try {
    await client.connect(new StreamableHTTPClientTransport(endpoint, { authProvider: provider }))
    return {
      tools: async () => (await client.listTools()).tools,
      revision: async () => (await call('get_revision')).revision,
      call, write, close,
    }
  } catch (error) {
    await close()
    throw error
  }
}

// Follow both sets of pages. Don't combine results from different revisions.
export async function listLibrary(glean) {
  let revision
  async function all(name, field, args = {}) {
    const rows = []
    let offset = 0
    do {
      const page = await glean.call(name, { ...args, offset })
      revision ??= page.revision
      if (revision !== page.revision) throw new Error('The library changed. Reload the list.')
      rows.push(...page[field])
      offset = page.nextOffset
    } while (offset != null)
    return rows
  }
  const languages = []
  for (const language of await all('get_library', 'languages')) {
    const lessons = await all('list_lessons', 'lessons', { languageId: language.id })
    languages.push({ ...language, lessons })
  }
  return { revision, languages }
}

if (import.meta.main) {
  const glean = await connectGlean()
  try {
    const { languages, revision } = await listLibrary(glean)
    console.log('Library revision', revision)
    for (const language of languages) {
      console.log(language.name)
      for (const lesson of language.lessons) console.log('  ', lesson.title)
    }
  } finally {
    await glean.close()
  }
}
