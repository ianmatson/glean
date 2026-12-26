import { Hono } from 'hono'

// The app works entirely on device. Keep this boundary read-only until
// project access, permission checks and conflict handling ship together.
const api = new Hono()

api.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
})

api.get('/api/health', (c) => c.json({ service: 'glean', status: 'ok' }))

api.notFound((c) => c.json({ error: 'not_found' }, 404))

export default api
