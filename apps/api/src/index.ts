import { Hono } from 'hono'
import { sync } from './sync.ts'
import { auth, type Env } from './auth.ts'

const api = new Hono<Env>()

api.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Cross-Origin-Resource-Policy', 'same-origin')
  c.header('Referrer-Policy', 'no-referrer')
  await next()
})

api.get('/api/health', (c) => c.json({ service: 'glean', status: 'ok' }))
api.route('/api/auth', auth)
api.route('/api/sync', sync)

// Binding errors can include addresses. Keep them out of responses and logs.
api.onError((_error, c) => c.json({ error: 'unavailable' }, 503))
api.notFound((c) => c.json({ error: 'not_found' }, 404))

export default api
