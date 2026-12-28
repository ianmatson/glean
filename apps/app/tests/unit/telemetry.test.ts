import { afterEach, expect, it, vi } from 'vitest';
import { report, startTelemetry } from '../../../../packages/telemetry/browser';

afterEach(() => vi.unstubAllGlobals());

it('keeps the WebKit throw site and Chrome bundle frames without the exception text or URL', () => {
  const origin = 'https://app.glean.ianm.app';
  const send = vi.fn(async (_url: string, _init: RequestInit) => new Response());
  vi.stubGlobal('fetch', send);
  vi.stubGlobal('navigator', { userAgent: 'Safari', onLine: true });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('location', new URL(origin + '/#/lesson/private-id?token=private-code'));
  startTelemetry('import');
  const error = new TypeError('private-filename.zip');
  error.stack = 'privateFunction@' + origin + '/assets/immerse-save-a1b2c3d4.js:2:83';
  report('save', error);
  error.stack = 'TypeError: private-filename.zip\n    at privateFunction (' + origin +
    '/assets/index-12345678.js:1:83)\n    at https://example.org/assets/index-deadbeef.js:1:90';
  report('save', error);
  expect(JSON.stringify(send.mock.calls)).not.toMatch(/private|example.org/);
  const signals = send.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
  expect(signals.filter(s => s.event === '$exception').map(s => s.frames)).toEqual([
    [{ file: 'immerse-save-a1b2c3d4.js', line: 2, column: 83 }],
    [{ file: 'index-12345678.js', line: 1, column: 83 }],
  ]);
});
