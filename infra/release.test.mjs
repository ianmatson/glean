import assert from 'node:assert/strict'
import { test } from 'node:test'
import { publish } from './release.mjs'

function fixture() {
  const live = { app: 'old-app', marketing: 'old-marketing' }
  const events = []
  const operations = {
    current: site => live[site],
    upload(site) {
      events.push('stage ' + site)
      return 'new-' + site
    },
    activate(site, id) {
      events.push('activate ' + id)
      live[site] = id
    },
    checkApp() { events.push('verify app') },
    report() {},
  }
  return { live, events, operations }
}

test('stage both Workers and verify the app before releasing the site', async () => {
  const { events, operations } = fixture()
  await publish(operations)
  assert.deepEqual(events, [
    'stage app', 'stage marketing', 'activate new-app', 'verify app',
    'activate new-marketing',
  ])
})

test('a failed second upload leaves both live versions alone', async () => {
  const { events, operations } = fixture()
  const upload = operations.upload
  operations.upload = site => {
    if (site === 'marketing') throw Error('upload failed')
    return upload(site)
  }
  await assert.rejects(publish(operations), /upload failed/)
  assert.deepEqual(events, ['stage app'])
})

test('a failed app check restores the app before any further traffic switch', async () => {
  const { live, events, operations } = fixture()
  operations.checkApp = () => { throw Error('bad release') }
  await assert.rejects(publish(operations), /bad release/)
  assert.equal(live.app, 'old-app')
  assert.ok(!events.includes('activate new-marketing'))
})

test('a lost response after the last traffic switch restores both versions in reverse order', async () => {
  const { live, events, operations } = fixture()
  const activate = operations.activate
  operations.activate = (site, id) => {
    activate(site, id)
    if (id === 'new-marketing') throw Error('disconnected')
  }
  await assert.rejects(publish(operations), /disconnected/)
  assert.deepEqual(live, { app: 'old-app', marketing: 'old-marketing' })
  assert.deepEqual(events.slice(-2), ['activate old-marketing', 'activate old-app'])
})

test('a concurrent deployment is preserved during recovery', async () => {
  const { live, operations } = fixture()
  operations.checkApp = () => {
    live.app = 'external'
    throw Error('bad release')
  }
  await assert.rejects(publish(operations), /bad release/)
  assert.equal(live.app, 'external')
})
