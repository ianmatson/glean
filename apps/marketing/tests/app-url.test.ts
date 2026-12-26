import { expect, it } from 'vitest';
import { appUrl } from '../src/app-url';

it.each([
  ['https:', 'glean.ianm.app', '', 'https://app.glean.ianm.app/'],
  ['https:', 'some-preview.example', '', 'https://app.glean.ianm.app/'],
  ['https:', 'localhost.example', '', 'https://app.glean.ianm.app/'],
  ['http:', 'localhost', '5174', 'http://localhost:5173/'],
  ['http:', '127.0.0.1', '5174', 'http://127.0.0.1:5173/'],
  ['http:', 'localhost', '4174', 'http://localhost:4173/'],
])('from %s//%s:%s opens %s', (protocol, hostname, port, expected) => {
  expect(appUrl({ protocol, hostname, port })).toBe(expected);
});
