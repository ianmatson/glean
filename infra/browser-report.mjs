import { appendFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const seconds = ms => (ms / 1000).toFixed(1) + 's'

// Keep the summary to source metadata. An error, page snapshot or console log can contain lesson data.
function title(text) {
  return text.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').replaceAll('`', "'").replaceAll('##[', '## [').slice(0, 240)
}

export function report(tests, result, env = process.env) {
  const totals = { expected: 0, unexpected: 0, skipped: 0, flaky: 0 }
  const times = new Map()
  const failures = []
  const flakes = []
  const repo = env.GITHUB_REPOSITORY
  const sha = env.GITHUB_SHA
  const source = /^[\w.-]+\/[\w.-]+$/.test(repo) && /^[a-f\d]{40}$/.test(sha)
    ? `https://github.com/${repo}/blob/${sha}/` : null

  for (const test of tests) {
    const outcome = test.outcome()
    totals[outcome]++
    const path = relative(root, test.location.file).replaceAll('\\', '/')
    const file = /^[\w./-]+$/.test(path) && !path.split('/').includes('..') ? path : null
    const ms = test.results.reduce((sum, attempt) => sum + attempt.duration, 0)
    if (file && ms) times.set(file, (times.get(file) ?? 0) + ms)
    if (outcome !== 'unexpected' && outcome !== 'flaky') continue
    const line = test.location.line
    const here = file && Number.isSafeInteger(line) && line > 0
    const label = here ? `\`${file}:${line}\`` : 'Unknown file'
    const link = here && source ? `[${label}](${source}${file}#L${line})` : label
    const name = title(test.title)
    const error = outcome === 'unexpected'
    const where = here ? ` file=${file},line=${line}` : ''
    const message = name.replaceAll('%', '%25').replaceAll(':', '%3A')
    ;(error ? failures : flakes).push({
      row: `- ${error ? 'Failed' : 'Flaky'} · ${link} · \`${name}\``,
      annotation: `::${error ? 'error' : 'warning'}${where}::${message}`,
    })
  }

  const summary = `Playwright ${result.status} in ${seconds(result.duration)} · ${totals.expected} passed · ${totals.unexpected} failed · ${totals.skipped} skipped · ${totals.flaky} flaky`
  const issues = [...failures, ...flakes].slice(0, 10)
  const lines = [`### ${summary}`, '', ...issues.map(issue => issue.row)]
  const remaining = failures.length + flakes.length - issues.length
  if (remaining) lines.push(`- ${remaining} more in the job log`)
  if (times.size) {
    lines.push('', '**Slowest files by total test time, including retries**', '')
    for (const [file, ms] of [...times].sort((a, b) => b[1] - a[1]).slice(0, 5)) {
      lines.push(`- ${seconds(ms)} · \`${file}\``)
    }
  }
  return { summary, markdown: lines.join('\n') + '\n', annotations: issues.map(issue => issue.annotation) }
}

export default class BrowserReport {
  onBegin(config, suite) {
    this.suite = suite
  }

  async onEnd(result) {
    const { summary, markdown, annotations } = report(this.suite?.allTests() ?? [], result)
    console.log(summary)
    if (process.env.GITHUB_ACTIONS) for (const annotation of annotations) console.log(annotation)
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown)
  }
}
