import { Hono } from 'hono'
import { drafts } from './drafts.ts'
import { mcp } from './mcp.ts'
import { oauth } from './oauth.ts'
import { sync } from './sync.ts'
import { auth, type Env } from './auth.ts'
import { reportWorkerError, telemetry } from './telemetry.ts'

const api = new Hono<Env>()

api.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Cross-Origin-Resource-Policy', 'same-origin')
  c.header('Referrer-Policy', 'no-referrer')
  await next()
})

api.get('/api/health', (c) => c.json({ service: 'glean', status: 'ok' }))
api.route('/api/events', telemetry)
api.route('/api/auth', auth)
api.route('/api/sync', sync)
api.route('/api/drafts', drafts)
api.route('/api/mcp', mcp)
api.route('/', oauth)

// Binding errors can include addresses. Keep them out of responses and logs.
api.onError((error, c) => {
  if (c.env?.POSTHOG_PROJECT_TOKEN && c.req.path !== '/api/events') {
    c.executionCtx.waitUntil(reportWorkerError(c.env, error))
  }
  return c.json({ error: 'unavailable' }, 503)
})
api.notFound((c) => c.json({ error: 'not_found' }, 404))

export default api
