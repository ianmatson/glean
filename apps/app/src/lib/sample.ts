import type { Change, Stores } from './db';

// Real recordings from Lingua Libre. Credits ship beside each set.
// The animals came first, so their ids and paths are in people's libraries and
// backups. They must never change.
const SETS = [
  {
    lesson: 'sample-table', title: 'On the table', folder: 'table', item: (key: string) => `sample-table-${key}`, clip: (key: string) => `sample-table-clip-${key}`,
    words: [['lime', 'Lime', 'jeruk nipis'], ['glass', 'Glass', 'gelas'], ['spoon', 'Spoon', 'sendok'], ['sugar', 'Sugar', 'gula'], ['bottle', 'Bottle', 'botol'], ['bread', 'Bread', 'roti']],
  },
  {
    lesson: 'sample-animals', title: 'Six animals', folder: 'animals', item: (key: string) => `sample-item-${key}`, clip: (key: string) => `sample-clip-${key}`,
    words: [['cat', 'Cat', 'kucing'], ['dog', 'Dog', 'anjing'], ['bird', 'Bird', 'burung'], ['chicken', 'Chicken', 'ayam'], ['cow', 'Cow', 'sapi'], ['goat', 'Goat', 'kambing']],
  },
] as const;

export const SAMPLE_LANGUAGE = 'sample-indonesian';
export const SAMPLE_LESSON = 'sample-table';
export const SAMPLE_LESSONS: string[] = SETS.map((set) => set.lesson);
export const SAMPLE_ASSET = /^\/(animals|table)\/[a-z]+\.(jpg|wav)$/;
/** A taste of it, for someone who hasn't opened it yet. */
export const SAMPLE_PICTURES = SETS[0].words.slice(0, 3).map(([key]) => ({ item: SETS[0].item(key), media: { kind: 'asset', path: `/table/${key}.jpg` } as const }));

export const creditsOf = (lessonId: string) => `/${SETS.find((set) => set.lesson === lessonId)?.folder ?? 'table'}/credits.txt`;

/** Dated at zero so any change someone makes, on any device, counts as newer. */
export function sampleChanges(): Change[] {
  const stamp = { createdAt: 0, updatedAt: 0 };
  return [
    { store: 'languages', put: { id: SAMPLE_LANGUAGE, name: 'Indonesian', sample: true, ...stamp } },
    ...SETS.flatMap(({ lesson, title, folder, item, clip, words }): Change[] => [
      { store: 'lessons', put: { id: lesson, languageId: SAMPLE_LANGUAGE, title, level: 'words', table: [item(words[0][0]), item(words[1][0])], sample: true, ...stamp } },
      ...words.flatMap(([key, cue, expression], order): Change[] => [
        {
          store: 'items',
          put: {
            id: item(key), lessonId: lesson, order, cue, expression, note: '',
            image: { kind: 'asset', path: `/${folder}/${key}.jpg` },
            flagged: false, mainClipId: null, right: 0, missed: 0, ...stamp,
          },
        },
        {
          store: 'clips',
          put: { id: clip(key), itemId: item(key), media: { kind: 'asset', path: `/${folder}/${key}.wav` }, source: 'sample', seconds: null, ...stamp },
        },
      ]),
    ]),
    { store: 'meta', put: { id: 'sample-added', value: true } },
  ];
}

/**
 * Only what a lesson is missing as a whole. A sample lesson that's already here
 * is left alone, so words someone changed or deleted in it stay that way.
 */
export function missingSample(lessons: readonly Stores['lessons'][], languages: readonly Stores['languages'][], wanted: readonly string[] = SAMPLE_LESSONS): Change[] {
  const here = new Set(lessons.map((lesson) => lesson.id));
  const add = new Set(wanted.filter((id) => !here.has(id)));
  if (!add.size) return [];
  const all = sampleChanges();
  const items = new Set(all.flatMap((change) => (change.store === 'items' && 'put' in change && add.has(change.put.lessonId) ? [change.put.id] : [])));
  return all.filter((change) => {
    if (!('put' in change)) return false;
    if (change.store === 'languages') return !languages.some((language) => language.id === change.put.id);
    if (change.store === 'lessons') return add.has(change.put.id);
    if (change.store === 'items') return items.has(change.put.id);
    if (change.store === 'clips') return items.has(change.put.itemId);
    return change.store === 'meta';
  });
}
