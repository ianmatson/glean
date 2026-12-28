import { errorKind, type browsers, type events, type Screen, type Stage } from './events';

const app = 'https://app.glean.ianm.app';
const site = 'https://glean.ianm.app';
let visit = '';
let screen: Screen = 'home';
let browser: typeof browsers[number] = 'Other';
let bundle: string | undefined;
const reported = new Set<string>();

type Details = {
  stage?: Stage;
  error?: ReturnType<typeof errorKind>;
  files?: number;
  lessons?: number;
  percent?: number;
  elapsed_ms?: number;
  attempt?: number;
  status?: number;
  frames?: { file: string; line: number; column: number }[];
};

export function track(event: typeof events[number], details: Details = {}) {
  if (!visit) return;
  try {
    if (!navigator.onLine) return;
    // No cookies, offline queue or additional code loaded into the app.
    void fetch(app + '/api/events', {
      method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      keepalive: true, signal: AbortSignal.timeout(5000),
      body: JSON.stringify({ event, visit, screen, browser, bundle, at: Date.now(), ...details }),
    }).catch(() => {});
  } catch { /* Analytics cannot block a library operation. */ }
}

export function view(next: Screen) {
  screen = next;
  track('$pageview');
}

// V8 and WebKit stack lines can include free text, filenames and full URLs.
// Keep only same-origin bundle coordinates, oldest frame first for PostHog.
function frames(error: unknown) {
  if (!(error instanceof Error) || typeof error.stack !== 'string') return [];
  const found = [];
  // WebKit starts with the throw site. V8 starts with the error message.
  for (const line of error.stack.slice(0, 8192).split('\n', 14)) {
    const match = /^(?:\s*at (?:[^()]*\()?|[^@\s]*@)(https:\/\/[^/\s]+)\/assets\/((?:index|immerse-save|immerse-zip)-[\w-]{8}\.js):(\d+):(\d+)\)?$/.exec(line);
    if (match && match[1] === location.origin) {
      found.push({ file: match[2]!, line: Number(match[3]), column: Number(match[4]) });
    }
    if (found.length === 6) break;
  }
  return found.reverse();
}

export function report(stage: Stage, error: unknown) {
  if (!visit) return;
  try {
    const type = errorKind(error);
    if (type === 'AbortError') return;
    const stack = frames(error);
    const top = stack.at(-1);
    const key = [screen, stage, type, top?.file, top?.line, top?.column].join('/');
    if (reported.has(key) || reported.size >= 30) return;
    reported.add(key);
    track('$exception', { stage, error: type, frames: stack });
  } catch { /* An arbitrary rejected object can throw on property access. */ }
}

export function startTelemetry(initial: Screen) {
  try {
    if (visit || location.origin !== (initial === 'marketing' ? site : app)
      || navigator.webdriver || navigator.doNotTrack === '1' || ('globalPrivacyControl' in navigator && navigator.globalPrivacyControl)) return;
    const ua = navigator.userAgent;
    bundle = /\/assets\/index-([\w-]{8})\.js$/.exec(import.meta.url)?.[1];
    browser = /Edg\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox'
      : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Other';
    visit = crypto.randomUUID();
    window.addEventListener('error', e => report('window', e.error));
    window.addEventListener('unhandledrejection', e => report('promise', e.reason));
    view(initial);
    if (initial === 'marketing') {
      document.addEventListener('click', e => {
        const link = e.target instanceof Element && e.target.closest('a');
        if (!link || link.origin !== app) return;
        track(link.hash === '#/sample' ? 'sample_link_clicked' : link.hash === '#/connections' ? 'connections_link_clicked' : 'app_link_clicked');
      }, { capture: true });
    }
  } catch { /* Optional even when storage or browser APIs are restricted. */ }
}
