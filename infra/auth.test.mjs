import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isolatedApp } from './local-app.mjs'

function cookie(response, name) {
  const header = response.headers.getSetCookie().find(value => value.startsWith(name + '='))
  assert.ok(header, 'Expected ' + name + ' cookie')
  return header.split(';')[0]
}

test('the compiled app Worker signs in through a simulated inbox and revokes the session', async t => {
  const { code: deliveredCode, call } = await isolatedApp(t)
  const email = 'lesson@example.org'
  const sent = await call('code', '', { email })
  assert.equal(sent.status, 200)
  assert.deepEqual(await sent.json(), { sent: true, retryAfter: 60 })
  const browser = cookie(sent, 'glean-code')
  const code = await deliveredCode()
  const signedIn = await call('verify', browser, { email, code })
  assert.equal(signedIn.status, 200)
  const session = cookie(signedIn, 'glean-session')
  const { account } = await signedIn.json()
  assert.equal(account.email, email)
  assert.deepEqual(await (await call('session', session)).json(), { account })
  const signedOut = await call('logout', session, { accountId: account.id })
  assert.equal(signedOut.status, 200)
  assert.deepEqual(await (await call('session', session)).json(), { account: null })
})
