import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { report } from './browser-report.mjs'

const env = { GITHUB_REPOSITORY: 'ianmatson/glean', GITHUB_SHA: 'f'.repeat(40) }
const result = { status: 'failed', duration: 12345 }

function example(outcome, file, durations, title = 'syncs a new lesson') {
  return {
    title,
    outcome: () => outcome,
    location: { file: fileURLToPath(new URL('../' + file, import.meta.url)), line: 37 },
    results: durations.map(duration => ({ duration, error: { message: 'private recording' } })),
  }
}

test('the browser report counts each case once and includes all attempts in file timings', () => {
  const file = 'apps/app/tests/e2e/sync.spec.ts'
  const tests = [
    example('expected', file, [2100]),
    example('skipped', file, []),
    example('flaky', file, [10000, 1100]),
    example('unexpected', 'apps/app/tests/e2e/login.spec.ts', [12000]),
  ]
  const { summary, markdown, annotations } = report(tests, result, env)
  assert.equal(summary, 'Playwright failed in 12.3s · 1 passed · 1 failed · 1 skipped · 1 flaky')
  assert.ok(markdown.includes(`https://github.com/ianmatson/glean/blob/${env.GITHUB_SHA}/${file}#L37`))
  assert.match(markdown, /13\.2s .*sync\.spec\.ts.*\n- 12\.0s .*login\.spec\.ts/)
  assert.deepEqual(annotations, [
    '::error file=apps/app/tests/e2e/login.spec.ts,line=37::syncs a new lesson',
    '::warning file=apps/app/tests/e2e/sync.spec.ts,line=37::syncs a new lesson',
  ])
  assert.ok(!markdown.includes('private recording'))
})

test('only source metadata reaches the summary and titles cannot start workflow commands', () => {
  const item = example('unexpected', '../secret/file.spec.ts', [1],
    'trick`[link](evil)\r\n::error::oops%0A##[warning]')
  const { markdown, annotations } = report([item], result, env)
  assert.deepEqual(annotations, ["::error::trick'[link](evil) %3A%3Aerror%3A%3Aoops%250A## [warning]"])
  assert.doesNotMatch(markdown, /secret|private recording|\n::|github\.com|trick`/)
})

test('empty runs remain failures and a cascade of failures produces a bounded summary', () => {
  assert.match(report([], result, {}).summary, /failed in 12\.3s/)
  const tests = Array.from({ length: 12 }, (_, i) => example('unexpected', `test-${i}.ts`, [i * 1000]))
  const { markdown, annotations } = report(tests, result, {})
  assert.equal(annotations.length, 10)
  assert.match(markdown, /12 failed.*\n/)
  assert.match(markdown, /2 more in the job log/)
  assert.equal(markdown.match(/^- \d+\.\ds/gm).length, 5)
  assert.ok(!markdown.includes('github.com'))
})
