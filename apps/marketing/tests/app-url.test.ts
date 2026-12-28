import { expect, it } from 'vitest';
import { appUrl } from '../src/app-url';

// The preview build on 4174 is covered by the links in tests/e2e.
it('opens the published app from the published site, and the local one while developing', () => {
  expect(appUrl({ protocol: 'https:', hostname: 'glean.ianm.app', port: '' })).toBe('https://app.glean.ianm.app/');
  expect(appUrl({ protocol: 'http:', hostname: 'localhost', port: '5174' })).toBe('http://localhost:5173/');
});
