import type { D1Database, R2Bucket, RateLimit, SendEmail } from '@cloudflare/workers-types'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { getCookie, setCookie } from 'hono/cookie'
import {
  cancelCode, codeLifetime, currentAccount, issueCode, resendDelay,
  sessionLifetime, signIn, signOut, verifyCode,
} from './accounts.ts'

export type Env = {
  Bindings: {
    ACCOUNTS: D1Database; EMAIL: SendEmail; AUTH_LIMIT: RateLimit; LIBRARY: R2Bucket; SYNC_LIMIT: RateLimit
    EVENT_LIMIT?: RateLimit; POSTHOG_PROJECT_TOKEN?: string; POSTHOG_HOST?: string; GLEAN_RELEASE?: string
  }
  Variables: { account: string }
}
type AuthContext = Context<Env>
type CookieName = 'glean-session' | 'glean-code'

const production = 'https://app.glean.ianm.app'
export const auth = new Hono<Env>()

function cookieName(c: AuthContext, name: CookieName) {
  return c.req.url.startsWith('https:') ? '__Host-' + name : name
}

function token(c: AuthContext, name: CookieName) {
  const value = getCookie(c, cookieName(c, name))
  return value && /^[a-f0-9]{64}$/.test(value) ? value : undefined
}

function cookie(c: AuthContext, name: CookieName, value: string, maxAge: number) {
  setCookie(c, cookieName(c, name), value, {
    path: '/', httpOnly: true, secure: c.req.url.startsWith('https:'), sameSite: 'Strict', maxAge,
  })
}

// Use a single mailbox, never an address list, display name or raw header.
// Keep plus tags and dots. Do not impose one provider's aliasing conventions.
function address(input: unknown) {
  if (typeof input !== 'string' || /[\r\n]/.test(input)) return
  const email = input.trim().toLowerCase()
  if (email.length > 254) return
  const [local, domain, extra] = email.split('@')
  if (!local || !domain || extra !== undefined || local.length > 64) return
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return
  const labels = domain.split('.')
  if (labels.length < 2 || !labels.every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) return
  return email
}

export async function body(c: AuthContext): Promise<Record<string, unknown>> {
  const value: unknown = await c.req.json().catch(() => null)
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

export function limited(c: AuthContext, retryAfter: number) {
  c.header('Retry-After', String(retryAfter))
  return c.json({ error: 'rate_limited', retryAfter }, 429)
}

export function sameOrigin(c: AuthContext) {
  const { origin, hostname, protocol } = new URL(c.req.url)
  const local = protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
  const caller = c.req.header('Origin')
  const site = c.req.header('Sec-Fetch-Site')
  const read = c.req.method === 'GET' || c.req.method === 'HEAD'
  return (local || origin === production) && (caller === origin || (read && caller === undefined))
    && (!site || site === 'same-origin' || site === 'none')
}

export function sessionToken(c: AuthContext) {
  return token(c, 'glean-session')
}

auth.use('*', async (c, next) => {
  if (!sameOrigin(c)) return c.json({ error: 'forbidden' }, 403)
  if (c.req.method === 'POST') {
    if (c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return c.json({ error: 'invalid_request' }, 415)
    }
    if (c.req.path === '/api/auth/code' || c.req.path === '/api/auth/verify') {
      const key = c.req.path + '/' + (c.req.header('CF-Connecting-IP') ?? 'local')
      if (!(await c.env.AUTH_LIMIT.limit({ key })).success) return limited(c, 60)
    }
  }
  await next()
})

auth.use('*', bodyLimit({
  maxSize: 2048, onError: c => c.json({ error: 'invalid_request' }, 413),
}))

auth.get('/session', async c => {
  const session = sessionToken(c)
  const account = session ? await currentAccount(c.env.ACCOUNTS, session) : null
  return c.json({ account })
})

auth.post('/code', async c => {
  const email = address((await body(c)).email)
  if (!email) return c.json({ error: 'invalid_email' }, 400)
  const issued = await issueCode(c.env.ACCOUNTS, email)
  if (issued.retryAfter !== undefined) return limited(c, issued.retryAfter)
  try {
    await c.env.EMAIL.send({
      from: 'signin@glean.ianm.app',
      to: email,
      subject: 'Your Glean sign-in code',
      text: [
        'Your Glean sign-in code is ' + issued.code + '.',
        'Enter this code in the browser where you requested it. It expires in 10 minutes.',
        'Do not share this code. If you did not request it, you can ignore this email.',
      ].join('\n\n'),
    })
  } catch {
    await cancelCode(c.env.ACCOUNTS, issued.key)
    return c.json({ error: 'unavailable' }, 503)
  }
  cookie(c, 'glean-code', issued.browser, codeLifetime)
  return c.json({ sent: true, retryAfter: resendDelay })
})

auth.post('/verify', async c => {
  const input = await body(c)
  const email = address(input.email)
  const code = input.code
  const browser = token(c, 'glean-code')
  if (!email || !browser || typeof code !== 'string' || !/^[0-9]{6}$/.test(code)
    || !await verifyCode(c.env.ACCOUNTS, email, browser, code)) {
    return c.json({ error: 'invalid_code' }, 400)
  }
  const { token: session, account } = await signIn(c.env.ACCOUNTS, email, sessionToken(c))
  cookie(c, 'glean-code', '', 0)
  cookie(c, 'glean-session', session, sessionLifetime)
  return c.json({ account })
})

auth.post('/logout', async c => {
  const { accountId } = await body(c)
  if (typeof accountId !== 'string' || !accountId) return c.json({ error: 'invalid_request' }, 400)
  const session = sessionToken(c)
  if (session && await signOut(c.env.ACCOUNTS, session, accountId)) {
    cookie(c, 'glean-session', '', 0)
    cookie(c, 'glean-code', '', 0)
  }
  return c.json({ account: null })
})
