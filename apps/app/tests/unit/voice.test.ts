import { expect, it } from 'vitest';
import { sampleChanges } from '../../src/lib/sample';
import type { Clip } from '../../src/lib/types';
import { measure, sampleVoice, ticks, voiceOf } from '../../src/lib/voice';

const lengths = (path: string) => [...path.matchAll(/M([\d.-]+) ([\d.-]+)L([\d.-]+) ([\d.-]+)/g)].map(([, a, b, c, d]) => Math.hypot(Number(c) - Number(a), Number(d) - Number(b)));

it('takes the loudest moment of each part, across channels, against the loudest of all', () => {
  const left = new Float32Array([0, 0.1, -0.4, 0.2]);
  const right = new Float32Array([0, 0.2, 0, 0]);
  expect(measure([left, right], 2)).toEqual([0.5, 1]);
  expect(measure([new Float32Array(8)], 2)).toEqual([0, 0]);
  expect(measure([new Float32Array([0.5])], 4)).toHaveLength(4);
});

it('draws one mark per step, longer where the voice is louder', () => {
  const [quiet, loud] = lengths(ticks([0, 1], 2, 30, 2, 18));
  expect(quiet).toBeCloseTo(2);
  expect(loud).toBeCloseTo(18);
  expect(new Set(lengths(ticks(null, 48, 30, 2, 18)).map((length) => length.toFixed(1)))).toEqual(new Set(['2.0']));
});

it('has a measured shape for every bundled recording, and none for a missing one', async () => {
  const clips = sampleChanges().flatMap((change) => (change.store === 'clips' && 'put' in change ? [change.put] : []));
  expect(clips).toHaveLength(6);
  for (const clip of clips) expect(Math.max(...sampleVoice(clip)!)).toBe(1);
  const gone: Clip = { ...clips[0]!, id: 'gone', media: { kind: 'blob', id: 'gone' }, source: 'recorded', seconds: 1 };
  expect(sampleVoice(gone)).toBeNull();
  expect(await voiceOf(gone)).toBeNull();
});
