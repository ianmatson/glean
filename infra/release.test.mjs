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
    check(site) { events.push('verify ' + site) },
    report() {},
  }
  return { live, events, operations }
}

test('stage both Workers and verify the app before releasing the site', async () => {
  const { events, operations } = fixture()
  await publish(operations)
  assert.deepEqual(events, [
    'stage app', 'stage marketing', 'activate new-app', 'verify app',
    'activate new-marketing', 'verify marketing',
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

for (const failure of ['app', 'marketing']) {
  test('a failed live check restores everything changed through ' + failure, async () => {
    const { live, events, operations } = fixture()
    operations.check = site => { if (site === failure) throw Error('bad release') }
    await assert.rejects(publish(operations), /bad release/)
    assert.deepEqual(live, { app: 'old-app', marketing: 'old-marketing' })
    if (failure === 'app') assert.ok(!events.includes('activate new-marketing'))
    else assert.deepEqual(events.slice(-2), ['activate old-marketing', 'activate old-app'])
  })
}

test('a lost response after switching traffic also triggers recovery', async () => {
  const { live, operations } = fixture()
  const activate = operations.activate
  operations.activate = (site, id) => {
    activate(site, id)
    if (id === 'new-app') throw Error('disconnected')
  }
  await assert.rejects(publish(operations), /disconnected/)
  assert.equal(live.app, 'old-app')
})

test('a concurrent deployment is preserved during recovery', async () => {
  const { live, operations } = fixture()
  operations.check = site => {
    if (site === 'marketing') {
      live.app = 'external'
      throw Error('bad release')
    }
  }
  await assert.rejects(publish(operations), /bad release/)
  assert.deepEqual(live, { app: 'external', marketing: 'old-marketing' })
})

test('recover the app even if restoring the marketing site fails', async () => {
  const { live, operations } = fixture()
  const activate = operations.activate
  operations.check = site => { if (site === 'marketing') throw Error('bad release') }
  operations.activate = (site, id) => {
    if (id === 'old-marketing') throw Error('restore failed')
    activate(site, id)
  }
  await assert.rejects(publish(operations), error => {
    assert.deepEqual(error.errors.map(item => item.message), ['bad release', 'restore failed'])
    return true
  })
  assert.equal(live.app, 'old-app')
})
