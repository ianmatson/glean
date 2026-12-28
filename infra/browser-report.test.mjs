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

test('a retried test contributes all its time but only one warning', () => {
  const file = 'apps/app/tests/e2e/sync.spec.ts'
  const tests = [
    example('expected', file, [2100]),
    example('flaky', file, [10000, 1100]),
    example('unexpected', 'apps/app/tests/e2e/login.spec.ts', [12000]),
  ]
  const { markdown, annotations } = report(tests, result, env)
  assert.match(markdown, /13\.2s .*sync\.spec\.ts/)
  assert.equal(annotations.filter(line => line.startsWith('::error ')).length, 1)
  assert.equal(annotations.filter(line => line.startsWith('::warning ')).length, 1)
})

test('test output cannot leak private details or inject a second workflow command', () => {
  const item = example('unexpected', '../secret/file.spec.ts', [1],
    'trick`[link](evil)\r\n::error::oops%0A##[warning]')
  const { markdown, annotations } = report([item], result, env)
  assert.doesNotMatch(annotations.join(''), /[\r\n]|%0A|##\[|secret|private recording/)
  assert.doesNotMatch(markdown, /secret|private recording|\n::|github\.com|trick`/)
})
