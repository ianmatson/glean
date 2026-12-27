import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { photograph, PICTURES, STEPS, type PictureId } from '../src/pictures';

const open = (path: string) => new URL(`../public/${path}`, import.meta.url);
const sizes = (name: Parameters<typeof photograph>[0]) => {
  const { src, srcset } = photograph(name);
  return [src, ...srcset.split(', ').map((entry) => entry.split(' ')[0]!)];
};

it.each(Object.entries(PICTURES))('%s has a recording, every size of its photograph and a credit', (id, { word }) => {
  for (const file of [`/demo/${id}.wav`, ...sizes(id as PictureId)]) expect(existsSync(open(file.slice(1))), file).toBe(true);
  expect(readFileSync(open('demo/credits.txt'), 'utf8')).toContain(`${id}.wav · ${word}\nhttps://commons.wikimedia.org/`);
});

it('publishes every size of each step, and no recording or picture the page does not use', () => {
  const recordings = readdirSync(open('demo/')).filter((name) => name !== 'credits.txt');
  expect(recordings.sort()).toEqual(Object.keys(PICTURES).map((id) => `${id}.wav`).sort());

  const source = new URL('../src/', import.meta.url);
  const written = readdirSync(source).flatMap((file) => readFileSync(new URL(file, source), 'utf8').match(/\/table\/[\w-]+\.webp/g) ?? []);
  const used = new Set([...written, ...[...Object.keys(PICTURES) as PictureId[], ...STEPS.map(({ photo }) => photo)].flatMap(sizes)]);
  expect(readdirSync(open('table/')).map((name) => `/table/${name}`).sort()).toEqual([...used].sort());
});
