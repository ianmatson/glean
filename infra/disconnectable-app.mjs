import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { isolatedApp } from './local-app.mjs'

// Playwright's route mocks and offline control do not reliably reach WebKit's
// service worker. Close the connections below the browser instead. This also
// tests a lost upstream link when the device still reports it is online.
export async function disconnectableApp(t) {
  const { url, code } = await isolatedApp(t)
  let connected = true
  const server = createServer((req, res) => {
    if (!connected) return req.socket.destroy()
    if (req.headers.host !== address.host || !req.url.startsWith('/') || !['GET', 'HEAD', 'POST', 'PUT'].includes(req.method)) {
      return res.writeHead(400).end()
    }
    const headers = { ...req.headers, host: url.host }
    if (headers.origin === address.origin) headers.origin = url.origin
    const upstream = request(url, {
      path: req.url, method: req.method, headers,
    }, response => {
      res.writeHead(response.statusCode, response.headers)
      response.on('error', () => res.destroy())
      response.pipe(res)
    })
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
    req.pipe(upstream)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = new URL('http://127.0.0.1:' + server.address().port)
  t.after(async () => {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  })
  return {
    origin: address.origin,
    code,
    disconnect() {
      connected = false
      server.closeAllConnections()
    },
    reconnect() { connected = true },
  }
}
