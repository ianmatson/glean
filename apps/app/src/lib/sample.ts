import type { Change } from './db';

// Recordings from Lingua Libre. Credits ship beside them in /animals/credits.txt.
const ANIMALS = [
  ['cat', 'Cat', 'kucing'],
  ['dog', 'Dog', 'anjing'],
  ['bird', 'Bird', 'burung'],
  ['chicken', 'Chicken', 'ayam'],
  ['cow', 'Cow', 'sapi'],
  ['goat', 'Goat', 'kambing'],
] as const;

export const SAMPLE_LESSON = 'sample-animals';
export const SAMPLE_ASSET = /^\/animals\/[a-z]+\.(jpg|wav)$/;

export function sampleChanges(): Change[] {
  // Dated at zero so any change someone makes, on any device, counts as newer.
  const stamp = { createdAt: 0, updatedAt: 0 };
  const id = (key: string) => `sample-item-${key}`;
  return [
    { store: 'languages', put: { id: 'sample-indonesian', name: 'Indonesian', sample: true, ...stamp } },
    {
      store: 'lessons',
      put: { id: SAMPLE_LESSON, languageId: 'sample-indonesian', title: 'Six animals', level: 'words', table: [id('cat'), id('dog')], sample: true, ...stamp },
    },
    ...ANIMALS.flatMap(([key, cue, expression], order): Change[] => [
      {
        store: 'items',
        put: {
          id: id(key), lessonId: SAMPLE_LESSON, order, cue, expression, note: '',
          image: { kind: 'asset', path: `/animals/${key}.jpg` },
          flagged: false, mainClipId: null, right: 0, missed: 0, ...stamp,
        },
      },
      {
        store: 'clips',
        put: { id: `sample-clip-${key}`, itemId: id(key), media: { kind: 'asset', path: `/animals/${key}.wav` }, source: 'sample', seconds: null, ...stamp },
      },
    ]),
    { store: 'meta', put: { id: 'sample-added', value: true } },
  ];
}
