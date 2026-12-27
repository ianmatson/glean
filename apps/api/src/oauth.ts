import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { getCookie, setCookie } from 'hono/cookie'
import { randomToken, sessionOwner } from './accounts.ts'
import { body, limited, sameOrigin, sessionToken, type Env } from './auth.ts'

type Ctx = Context<Env>
const production = 'https://app.glean.ianm.app'
const scope = 'library:manage'
const grants = ['authorization_code', 'refresh_token']
const hex = /^[0-9a-f]{64}$/
const consentSeconds = 600
const codeSeconds = 120
const hour = 3600
const day = 24 * hour
const issuer = (c: Ctx) => new URL(c.req.url).origin
const resource = (c: Ctx) => issuer(c) + '/api/mcp'
const cookieName = (c: Ctx) => (c.req.url.startsWith('https:') ? '__Host-' : '') + 'glean-oauth'
const contentType = (c: Ctx) => c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase()

function validHost(c: Ctx) {
  const url = new URL(c.req.url)
  return url.origin === production || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
}

async function sha256(value: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
}

async function digest(value: string) {
  return Array.from(await sha256(value), b => b.toString(16).padStart(2, '0')).join('')
}

async function challenge(verifier: string) {
  return btoa(String.fromCharCode(...await sha256(verifier))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

// Use the exact callback selected for this request, even if a client lists
// several destinations. Registration metadata is untrusted and never fetched.
function clientName(uri: unknown) {
  if (typeof uri !== 'string' || uri.length > 1024) return
  if (uri === 'https://chatgpt.com/connector_platform_oauth_redirect'
    || /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,256}$/.test(uri)) return 'ChatGPT'
  if (uri === 'https://claude.ai/api/mcp/auth_callback') return 'Claude'
  if (/^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}(\/[A-Za-z0-9._~/-]*)?$/.test(uri)
      && URL.canParse(uri) && new URL(uri).port) return 'Local app'

  // Check the raw form first. URL parsing alone normalizes backslashes,
  // dot segments and other spellings that could disguise the destination.
  const hosted = /^https:\/\/[A-Za-z0-9.-]+(?::[1-9]\d{0,4})?(\/[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*\/?)$/.exec(uri)
  if (!hosted || !URL.canParse(uri)) return
  const url = new URL(uri)
  if (url.pathname !== hosted[1] || url.hostname.length > 253) return
  const labels = url.hostname.split('.')
  if (labels.length < 2 || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return
  const tld = labels.at(-1)!
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(tld) || ['local', 'internal', 'arpa', 'onion', 'invalid'].includes(tld)) return
  if (labels.some(label => ['chatgpt', 'claude', 'localhost'].includes(label))) return
  return url.host
}

function describe(redirect: string) {
  return { client: clientName(redirect)!, redirectOrigin: new URL(redirect).origin, libraryAccess: true }
}

function unique(params: URLSearchParams) {
  const names = new Set<string>()
  for (const key of params.keys()) {
    if (names.has(key)) return false
    names.add(key)
  }
  return true
}

export const oauth = new Hono<Env>()

function protectedResource(c: Ctx) {
  if (!validHost(c)) return c.json({ error: 'forbidden' }, 403)
  return c.json({
    resource: resource(c),
    authorization_servers: [issuer(c)],
    bearer_methods_supported: ['header'],
    scopes_supported: [scope],
  })
}

oauth.get('/.well-known/oauth-protected-resource', protectedResource)
oauth.get('/.well-known/oauth-protected-resource/api/mcp', protectedResource)
oauth.get('/.well-known/oauth-authorization-server', c => {
  if (!validHost(c)) return c.json({ error: 'forbidden' }, 403)
  const base = issuer(c) + '/api/oauth/'
  return c.json({
    issuer: issuer(c),
    authorization_endpoint: base + 'authorize',
    registration_endpoint: base + 'register',
    token_endpoint: base + 'token',
    revocation_endpoint: base + 'revoke',
    response_types_supported: ['code'],
    grant_types_supported: grants,
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
    scopes_supported: [scope],
  })
})

oauth.use('/api/oauth/*', async (c, next) => {
  if (!validHost(c)) return c.json({ error: 'forbidden' }, 403)
  const origin = c.req.header('Origin')
  if (c.req.method === 'POST' && origin !== undefined && origin !== issuer(c)) {
    return c.json({ error: 'forbidden' }, 403)
  }
  const key = c.req.path + '/' + (c.req.header('CF-Connecting-IP') ?? 'local')
  if (!(await c.env.AUTH_LIMIT.limit({ key })).success) return limited(c, 60)
  await next()
})
oauth.use('/api/oauth/*', bodyLimit({ maxSize: 8192, onError: c => c.json({ error: 'invalid_request' }, 413) }))

oauth.post('/api/oauth/register', async c => {
  if (contentType(c) !== 'application/json') return c.json({ error: 'invalid_request' }, 415)
  const fields = await body(c)
  const redirects = fields.redirect_uris
  if (!Array.isArray(redirects) || redirects.length < 1 || redirects.length > 5 || !redirects.every(clientName)) {
    return c.json({ error: 'invalid_redirect_uri' }, 400)
  }
  const requested = fields.grant_types === undefined ? grants : fields.grant_types
  if ((fields.token_endpoint_auth_method !== undefined && fields.token_endpoint_auth_method !== 'none')
    || (fields.scope !== undefined && fields.scope !== scope)
    || (fields.response_types !== undefined && JSON.stringify(fields.response_types) !== '["code"]')
    || !Array.isArray(requested) || !requested.includes('authorization_code') || !requested.every(x => grants.includes(x))) {
    return c.json({ error: 'invalid_client_metadata' }, 400)
  }
  const db = c.env.ACCOUNTS
  const id = randomToken()
  const refresh = Number(requested.includes('refresh_token'))
  const [, , , added] = await db.batch<{ created_at: number }>([
    db.prepare('DELETE FROM oauth_requests WHERE expires_at <= unixepoch()'),
    db.prepare('DELETE FROM oauth_connections WHERE expires_at <= unixepoch()'),
    db.prepare(`
      DELETE FROM oauth_clients WHERE created_at <= unixepoch() - ?
        AND NOT EXISTS (SELECT 1 FROM oauth_connections WHERE client_id = oauth_clients.id)
        AND NOT EXISTS (SELECT 1 FROM oauth_requests WHERE client_id = oauth_clients.id)
    `).bind(90 * day),
    db.prepare(`
      INSERT INTO oauth_clients(id, issuer, redirects, can_refresh, created_at)
      SELECT ?, ?, ?, ?, unixepoch() WHERE (SELECT COUNT(*) FROM oauth_clients) < 10000
      RETURNING created_at
    `).bind(id, issuer(c), JSON.stringify(redirects), refresh),
  ])
  const created = added!.results[0]?.created_at
  if (!created) return limited(c, 60)
  return c.json({
    client_id: id, client_id_issued_at: created, redirect_uris: redirects,
    grant_types: [...new Set(requested)], response_types: ['code'],
    token_endpoint_auth_method: 'none', scope,
  }, 201)
})

oauth.get('/api/oauth/authorize', async c => {
  const params = new URL(c.req.url).searchParams
  const client = params.get('client_id') ?? ''
  const redirect = params.get('redirect_uri') ?? ''
  const state = params.get('state')
  const pkce = params.get('code_challenge') ?? ''
  if (c.req.url.length > 8192 || !unique(params) || !hex.test(client) || !clientName(redirect)
    || (state !== null && !/^[\x20-\x7E]{1,4096}$/.test(state))) return c.json({ error: 'invalid_request' }, 400)
  const db = c.env.ACCOUNTS
  const known = await db.prepare(`
    SELECT 1 FROM oauth_clients WHERE id = ? AND issuer = ?
      AND EXISTS (SELECT 1 FROM json_each(redirects) WHERE value = ?)
  `).bind(client, issuer(c), redirect).first()
  // Never navigate to an unregistered URI, even to deliver an OAuth error.
  if (!known) return c.json({ error: 'invalid_request' }, 400)
  const fail = (error: string) => c.redirect(callback(issuer(c), redirect, state, { error }))
  if (params.get('response_type') !== 'code') return fail('unsupported_response_type')
  if (params.has('scope') && params.get('scope') !== scope) return fail('invalid_scope')
  if (params.get('resource') !== resource(c)) return fail('invalid_target')
  if (params.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(pkce)) return fail('invalid_request')
  const id = randomToken()
  const browser = randomToken()
  const [, inserted] = await db.batch([
    db.prepare('DELETE FROM oauth_requests WHERE expires_at <= unixepoch()'),
    db.prepare(`
      INSERT INTO oauth_requests(request_hash, browser_hash, client_id, redirect, challenge, state, expires_at, library_access)
      SELECT ?, ?, ?, ?, ?, ?, unixepoch() + ?, 1 WHERE (SELECT COUNT(*) FROM oauth_requests) < 2000
    `).bind(await digest(id), await digest(browser), client, redirect, pkce, state, consentSeconds),
  ])
  if (!inserted!.meta.changes) return limited(c, 60)
  setCookie(c, cookieName(c), browser, {
    httpOnly: true, secure: c.req.url.startsWith('https:'), sameSite: 'Lax', path: '/', maxAge: consentSeconds,
  })
  return c.redirect('/#/connect/' + id)
})

function callback(iss: string, uri: string, state: string | null, result: { error: string } | { code: string }) {
  const url = new URL(uri)
  url.search = new URLSearchParams({ ...result, iss, ...(state === null ? {} : { state }) }).toString()
  return url.href
}

// Only the normal Glean session can read a consent request, grant access or
// manage connections. A bearer token is never an alternative here.
oauth.use('/api/connections/*', async (c, next) => {
  if (!sameOrigin(c)) return c.json({ error: 'forbidden' }, 403)
  const session = sessionToken(c)
  const account = session && await sessionOwner(c.env.ACCOUNTS, session)
  if (!account) return c.json({ error: 'signed_out' }, 401)
  if (c.req.method === 'POST') {
    if (contentType(c) !== 'application/json') return c.json({ error: 'invalid_request' }, 415)
  } else if (c.req.header('X-Glean-Account') !== account) return c.json({ error: 'forbidden' }, 403)
  c.set('account', account)
  await next()
})
oauth.use('/api/connections/*', bodyLimit({ maxSize: 2048, onError: c => c.json({ error: 'invalid_request' }, 413) }))

async function pending(c: Ctx, id: string) {
  const browser = getCookie(c, cookieName(c))
  if (!browser || !hex.test(browser) || !hex.test(id)) return
  return [await digest(id), await digest(browser), issuer(c), await digest(sessionToken(c)!), c.get('account')] as const
}

// Compare the cookie and the still-live session in the same D1 transaction
// that consumes the request, even if another tab just switched accounts.
const matches = `
  library_access = 1 AND request_hash = ?1 AND browser_hash = ?2 AND expires_at > unixepoch()
    AND EXISTS (SELECT 1 FROM oauth_clients WHERE id = client_id AND issuer = ?3)
    AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?4 AND account_id = ?5 AND expires_at > unixepoch())
`

oauth.get('/api/connections/requests/:id', async c => {
  const expected = await pending(c, c.req.param('id'))
  const redirect = expected && await c.env.ACCOUNTS.prepare('SELECT redirect FROM oauth_requests WHERE ' + matches)
    .bind(...expected).first<string>('redirect')
  if (!redirect) return c.json({ error: 'not_found' }, 404)
  return c.json(describe(redirect))
})

oauth.post('/api/connections/requests/:id', async c => {
  const { accountId, allow, libraryAccess } = await body(c)
  if (accountId !== c.get('account')) return c.json({ error: 'forbidden' }, 403)
  // A cached page that only described drafting sends just { allow: true }.
  // Do not issue a code until the page confirms it displayed library access.
  if (typeof allow !== 'boolean' || (allow && libraryAccess !== true)) return c.json({ error: 'invalid_request' }, 400)
  const expected = await pending(c, c.req.param('id'))
  if (!expected) return c.json({ error: 'not_found' }, 404)
  const db = c.env.ACCOUNTS
  const code = randomToken()
  const batch = [db.prepare('DELETE FROM oauth_connections WHERE expires_at <= unixepoch()')]
  if (allow) batch.push(db.prepare(`
    INSERT INTO oauth_connections(id, account_id, client_id, resource, redirect, challenge, code_hash, created_at, expires_at, library_access)
    SELECT ?6, ?5, client_id, ?7, redirect, challenge, ?8, unixepoch(), unixepoch() + ?9, library_access
    FROM oauth_requests WHERE ${matches}
  `).bind(...expected, crypto.randomUUID(), resource(c), await digest(code), codeSeconds))
  batch.push(db.prepare('DELETE FROM oauth_requests WHERE ' + matches + ' RETURNING redirect, state').bind(...expected))
  const results = await db.batch<{ redirect: string; state: string | null }>(batch)
  const item = results.at(-1)?.results[0]
  if (!item) return c.json({ error: 'not_found' }, 404)
  const redirect = callback(issuer(c), item.redirect, item.state, allow ? { code } : { error: 'access_denied' })
  return c.json({ redirect })
})

oauth.get('/api/connections', async c => {
  const { results } = await c.env.ACCOUNTS.prepare(`
    SELECT id, redirect, created_at FROM oauth_connections
    WHERE library_access = 1 AND account_id = ? AND resource = ? AND expires_at > unixepoch() ORDER BY created_at DESC
  `).bind(c.get('account'), resource(c)).all<{ id: string; redirect: string; created_at: number }>()
  return c.json({
    connections: results.map(row => ({ id: row.id, ...describe(row.redirect), createdAt: row.created_at * 1000 })),
  })
})

oauth.post('/api/connections/:id/revoke', async c => {
  if ((await body(c)).accountId !== c.get('account')) return c.json({ error: 'forbidden' }, 403)
  await c.env.ACCOUNTS.prepare('DELETE FROM oauth_connections WHERE id = ? AND account_id = ? AND resource = ?')
    .bind(c.req.param('id'), c.get('account'), resource(c)).run()
  return c.json({ ok: true })
})

async function form(c: Ctx) {
  const fields = new URLSearchParams(await c.req.text())
  if (c.req.header('Authorization') || fields.has('client_secret') || fields.has('client_assertion')
    || !unique(fields) || !hex.test(fields.get('client_id') ?? '')) return
  return Object.fromEntries(fields)
}

oauth.post('/api/oauth/token', async c => {
  if (contentType(c) !== 'application/x-www-form-urlencoded') return c.json({ error: 'invalid_request' }, 415)
  const params = await form(c)
  if (!params) return c.json({ error: 'invalid_request' }, 400)
  if (params.resource !== resource(c)) return c.json({ error: 'invalid_target' }, 400)
  if (params.scope !== undefined && params.scope !== scope) return c.json({ error: 'invalid_scope' }, 400)
  const db = c.env.ACCOUNTS
  const client = params.client_id!
  const refreshable = await db.prepare('SELECT can_refresh FROM oauth_clients WHERE id = ? AND issuer = ?')
    .bind(client, issuer(c)).first<number>('can_refresh')
  if (refreshable === null) return c.json({ error: 'invalid_client' }, 400)

  const access = randomToken()
  const refresh = refreshable ? randomToken() : null
  const keys = [await digest(access), refresh ? await digest(refresh) : null] as const
  const invalid = () => c.json({ error: 'invalid_grant' }, 400)
  let expiresIn = hour
  if (params.grant_type === 'authorization_code') {
    // OAuth 2.1 omits redirect_uri at the token endpoint. Check the exact
    // registered value for clients that still send it. PKCE is mandatory.
    if (!hex.test(params.code ?? '') || (params.redirect_uri !== undefined && !clientName(params.redirect_uri))
      || !/^[A-Za-z0-9._~-]{43,128}$/.test(params.code_verifier ?? '')) return invalid()
    const match = 'library_access = 1 AND client_id = ? AND resource = ? AND code_hash = ? AND challenge = ? AND redirect = COALESCE(?, redirect)'
    const expected = [client, resource(c), await digest(params.code!), await challenge(params.code_verifier!), params.redirect_uri ?? null]
    const [, issued] = await db.batch([
      // A second exchange with the same verifier is a replay. No token from
      // the original exchange should survive it (RFC 6749 section 4.1.2).
      db.prepare('DELETE FROM oauth_connections WHERE access_hash IS NOT NULL AND ' + match).bind(...expected),
      db.prepare(`
        UPDATE oauth_connections SET access_hash = ?, refresh_hash = ?, access_until = unixepoch() + ?,
          expires_at = unixepoch() + ?
        WHERE access_hash IS NULL AND expires_at > unixepoch() AND ${match}
      `).bind(...keys, hour, refreshable ? 30 * day : hour, ...expected),
    ])
    if (!issued!.meta.changes) return invalid()
  } else if (params.grant_type === 'refresh_token') {
    if (!refresh || !hex.test(params.refresh_token ?? '')) return invalid()
    const expected = [client, resource(c), await digest(params.refresh_token!)]
    const valid = 'library_access = 1 AND client_id = ? AND resource = ? AND refresh_hash = ? AND expires_at > unixepoch()'
    const [, , rotated] = await db.batch<{ lifetime: number }>([
      db.prepare(`
        DELETE FROM oauth_connections WHERE client_id = ? AND resource = ?
          AND id = (SELECT connection_id FROM oauth_spent WHERE refresh_hash = ?)
      `).bind(...expected),
      db.prepare(`
        INSERT INTO oauth_spent(refresh_hash, connection_id)
        SELECT refresh_hash, id FROM oauth_connections WHERE ${valid}
      `).bind(...expected),
      db.prepare(`
        UPDATE oauth_connections SET access_hash = ?, refresh_hash = ?, access_until = unixepoch() + ?,
          expires_at = MIN(unixepoch() + ?, created_at + ?)
        WHERE ${valid}
        RETURNING MIN(access_until, expires_at) - unixepoch() AS lifetime
      `).bind(...keys, hour, 30 * day, 180 * day, ...expected),
    ])
    const lifespan = rotated!.results[0]?.lifetime
    if (!lifespan || lifespan < 0) return invalid()
    expiresIn = lifespan
  } else {
    return c.json({ error: 'unsupported_grant_type' }, 400)
  }
  c.header('Pragma', 'no-cache')
  return c.json({
    access_token: access, token_type: 'Bearer', expires_in: expiresIn, scope,
    ...(refresh ? { refresh_token: refresh } : {}),
  })
})

// RFC 7009 revocation. Never confirm if a token existed.
oauth.post('/api/oauth/revoke', async c => {
  if (contentType(c) !== 'application/x-www-form-urlencoded') return c.json({ error: 'invalid_request' }, 415)
  const params = await form(c)
  if (!params?.token) return c.json({ error: 'invalid_request' }, 400)
  const hash = await digest(params.token)
  await c.env.ACCOUNTS.prepare(`
    DELETE FROM oauth_connections WHERE client_id = ? AND resource = ? AND (access_hash = ? OR refresh_hash = ?)
  `).bind(params.client_id!, resource(c), hash, hash).run()
  return c.body(null, 200)
})

// A browser session cannot substitute for an MCP token or change its owner.
export async function bearer(c: Ctx): Promise<string | null> {
  if (!validHost(c) || c.req.path !== '/api/mcp') return null
  const token = /^Bearer ([a-f0-9]{64})$/i.exec(c.req.header('Authorization') ?? '')?.[1]
  if (!token) return null
  return c.env.ACCOUNTS.prepare(`
    SELECT account_id FROM oauth_connections
    WHERE library_access = 1 AND access_hash = ? AND resource = ? AND access_until > unixepoch() AND expires_at > unixepoch()
  `).bind(await digest(token), resource(c)).first<string>('account_id')
}
