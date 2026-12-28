import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sites, verifyLive } from './smoke.mjs'

const order = ['app', 'marketing']

// The two Workers cannot switch atomically. Stage both first, then check the
// app before the site that links to it. Never overwrite a concurrent release.
export async function publish({ current, upload, activate, checkApp, report }) {
  const plan = []
  for (const site of order) {
    const previous = await current(site)
    const version = await upload(site)
    plan.push({ site, previous, version })
    report(site + ' staged ' + version + ' (previously ' + previous + ')')
  }

  const attempted = []
  try {
    for (const entry of plan) {
      const { site, previous, version } = entry
      assert.equal(await current(site), previous, site + ' changed while staging')
      // The server may accept a deployment even if the CLI loses its response.
      attempted.push(entry)
      await activate(site, version, 'Release')
      if (site === 'app') await checkApp()
      assert.equal(await current(site), version, site + ' is no longer serving this release')
      report('Verified ' + sites[site] + ' at ' + version)
    }
  } catch (cause) {
    const errors = [cause]
    for (const { site, previous, version } of attempted.reverse()) {
      try {
        const serving = await current(site)
        if (serving === previous) continue
        if (serving !== version) {
          report(site + ' now has another deployment. Left ' + serving + ' untouched.')
          continue
        }
        await activate(site, previous, 'Restore after failed release')
        assert.equal(await current(site), previous, site + ' restore could not be confirmed')
        report('Restored ' + site + ' to ' + previous)
      } catch (error) {
        errors.push(error)
        report('Restore needs attention for ' + site + '. Previous version was ' + previous)
      }
    }
    if (errors.length > 1) throw new AggregateError(errors, 'Release and restore failed')
    throw cause
  }
}

function wrangler(site, args, { capture = false, env = {} } = {}) {
  return execFileSync('node_modules/.bin/wrangler', [...args, '--config', 'infra/' + site + '.jsonc'], {
    env: { ...process.env, ...env },
    stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
    encoding: 'utf8',
    timeout: 120_000,
  })
}

function versionId(id) {
  assert.match(id, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i)
  return id
}

function current(site) {
  const { versions } = JSON.parse(wrangler(site, ['deployments', 'status', '--json'], { capture: true }))
  assert.ok(versions?.length === 1 && versions[0].percentage === 100,
    'Expected one live version for ' + site + '. Refusing to replace a traffic split.')
  return versionId(versions[0].version_id)
}

function upload(site, sha) {
  const dir = mkdtempSync(join(tmpdir(), 'glean-'))
  try {
    const output = join(dir, 'wrangler.jsonl')
    // Inject the public ingestion token at release time. Build artifacts
    // and preview builds never need access to the production project.
    const vars = []
    if (site === 'app' && process.env.POSTHOG_PROJECT_TOKEN) {
      const { POSTHOG_PROJECT_TOKEN: token, POSTHOG_HOST: host } = process.env
      assert.ok(/^phc_[\w-]+$/.test(token) && /^https:\/\/(us|eu)\.i\.posthog\.com$/.test(host ?? ''), 'Invalid PostHog project configuration')
      vars.push('--var', 'POSTHOG_PROJECT_TOKEN:' + token, '--var', 'POSTHOG_HOST:' + host, '--var', 'GLEAN_RELEASE:' + sha.slice(0, 12))
    }
    wrangler(site, ['versions', 'upload', '--message', 'Glean ' + sha, '--tag', 'git-' + sha.slice(0, 12), ...vars],
      { env: { WRANGLER_OUTPUT_FILE_PATH: output } })
    const entries = readFileSync(output, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    const item = entries.find(entry => entry.type === 'version-upload' && entry.worker_name === 'glean-' + site)
    return versionId(item?.version_id)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  const { GITHUB_SHA: sha, GITHUB_STEP_SUMMARY: summary } = process.env
  assert.equal(process.env.GITHUB_REF, 'refs/heads/main', 'Only main can release')
  assert.match(sha, /^[0-9a-f]{40}$/)
  assert.ok(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN,
    'Missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN in the production environment')
  await publish({
    current,
    upload: site => upload(site, sha),
    activate: (site, id, reason) => wrangler(site, [
      'versions', 'deploy', id + '@100', '--yes', '--message', reason + ' · ' + sha,
    ]),
    checkApp: () => verifyLive(6),
    report(line) {
      console.log(line)
      if (summary) appendFileSync(summary, '- ' + line + '\n')
    },
  })
}
