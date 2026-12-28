import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { browsers, errorKind, errors, events, importMedia, importOperations, screens, stages } from '../../../packages/telemetry/events.ts'
import type { Env } from './auth.ts'

const app = 'https://app.glean.ianm.app'
const site = 'https://glean.ianm.app'
const frame = z.strictObject({
  file: z.string().regex(/^(index|immerse-save|immerse-zip)-[\w-]{8}\.js$/),
  line: z.int().positive(), column: z.int().nonnegative(),
})
const count = z.int().min(0).max(48_000).optional()

// Reject free text even if a future client accidentally sends it. Never
// forward a source request, cookie, IP, raw error, URL or library identifier.
const measurement = z.strictObject({
  visit: z.uuidv4(), event: z.enum(events), screen: z.enum(screens), browser: z.enum(browsers),
  at: z.int().optional(), bundle: z.string().regex(/^[\w-]{8}$/).optional(), attempt: z.int().positive().optional(),
  stage: z.enum(stages).optional(), error: z.enum(errors).optional(),
  files: count, lessons: count, completed_files: count, reused: count,
  operation: z.enum(importOperations).optional(), media: z.enum(importMedia).optional(),
  file_index: z.int().min(1).max(48_000).optional(),
  bytes: z.int().nonnegative().optional(), source_bytes: z.int().nonnegative().optional(),
  percent: z.int().min(0).max(100).optional(), elapsed_ms: z.int().nonnegative().optional(),
  status: z.int().min(0).max(599).optional(), frames: z.array(frame).max(6).optional(),
})

type Signal = z.infer<typeof measurement>
type Config = Pick<Env['Bindings'], 'POSTHOG_PROJECT_TOKEN' | 'POSTHOG_HOST' | 'GLEAN_RELEASE'>

export async function capture(env: Config, signal: Signal) {
  const { POSTHOG_PROJECT_TOKEN: token, POSTHOG_HOST: host } = env
  if (!token?.startsWith('phc_') || !host || !/^https:\/\/(us|eu)\.i\.posthog\.com$/.test(host)) return
  const { visit, event, frames, at, ...properties } = signal
  const now = Date.now()
  const timestamp = new Date(at && Math.abs(at - now) < 300_000 ? at : now).toISOString()
  const surface = event === 'telemetry_check' ? 'diagnostics' : signal.stage === 'api' ? 'api' : signal.screen === 'marketing' ? 'marketing' : 'app'
  const origin = surface === 'marketing' ? site : app
  const trace = frames?.map(f => ({ filename: origin + '/assets/' + f.file, lineno: f.line, colno: f.column, in_app: true }))
  const exception = event === '$exception' ? {
    $exception_list: [{
      type: signal.error, value: 'Glean ' + signal.stage + ' on ' + signal.screen,
      mechanism: { type: signal.stage, handled: !['window', 'promise', 'api'].includes(signal.stage!) },
      ...(trace?.length && { stacktrace: { type: 'raw', frames: trace } }),
    }],
  } : {}
  const response = await fetch(host + '/i/v0/e/', {
    // workerd supports manual redirects. Never forward a capture to another host.
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: token, distinct_id: visit, event, timestamp,
      properties: {
        ...properties, ...exception, surface, release: env.GLEAN_RELEASE,
        $process_person_profile: false, $geoip_disable: true, $ip: null,
        $lib: 'glean', $browser: signal.browser,
        ...(event === '$pageview' && { $current_url: origin + '/' + signal.screen, $pathname: '/' + signal.screen }),
      },
    }),
  })
  await response.body?.cancel()
  if (!response.ok) throw new Error('Ingestion unavailable')
}

export const telemetry = new Hono<Env>()
telemetry.post('/', bodyLimit({ maxSize: 2048 }), async c => {
  const origin = c.req.header('Origin')
  if ((origin !== app && origin !== site) || new URL(c.req.url).origin !== app) return c.body(null, 403)
  c.header('Access-Control-Allow-Origin', origin)
  if (!c.env.POSTHOG_PROJECT_TOKEN || !c.env.POSTHOG_HOST) return c.body(null, 204)
  const allowed = await c.env.EVENT_LIMIT?.limit({ key: c.req.header('CF-Connecting-IP') ?? 'unknown' })
  if (allowed && !allowed.success) return c.body(null, 429)
  const parsed = measurement.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success || (parsed.data.screen === 'marketing') !== (origin === site)
    || parsed.data.stage === 'api' || parsed.data.screen === 'api'
    || (parsed.data.event === '$exception' && (!parsed.data.error || !parsed.data.stage))) {
    return c.body(null, 400)
  }
  // Acknowledging a recovered checkpoint lets the client delete its only
  // copy. Propagate ingestion failures as 503 so it can retry later.
  const delivery = capture(c.env, parsed.data)
  if (parsed.data.event === 'immerse_import_interrupted') await delivery
  else c.executionCtx.waitUntil(delivery.catch(() => console.warn('Glean analytics unavailable')))
  return c.body(null, 204)
})

export function reportWorkerError(env: Config, error: unknown) {
  return capture(env, {
    visit: crypto.randomUUID(), event: '$exception', screen: 'api', browser: 'Other', stage: 'api', error: errorKind(error),
  }).catch(() => {})
}
