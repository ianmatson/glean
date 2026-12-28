import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { photograph, PICTURES, STEPS, type PictureId } from '../src/pictures';

const file = (path: string) => new URL(`../public${path}`, import.meta.url);

// A browser only asks for one size, so a page that looks right can still miss the others.
it('has every recording, a credit for it and every size of every photograph', () => {
  const ids = Object.keys(PICTURES) as PictureId[];
  const photographs = [...ids, ...STEPS.map(({ photo }) => photo)].flatMap((name) => {
    const { src, srcset } = photograph(name);
    return [src, ...srcset.split(', ').map((entry) => entry.split(' ')[0]!)];
  });
  const missing = [...ids.map((id) => `/demo/${id}.wav`), ...photographs].filter((path) => !existsSync(file(path)));
  expect(missing).toEqual([]);
  const credits = readFileSync(file('/demo/credits.txt'), 'utf8');
  expect(ids.filter((id) => !credits.includes(`${id}.wav`))).toEqual([]);
});
