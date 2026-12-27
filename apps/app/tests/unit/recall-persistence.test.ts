import { describe, expect, it } from 'vitest';
import { BackupError, checkRows, createBackup, readBackup, restoreBackup } from '../../src/lib/backup';
import { choose, Store } from '../../src/lib/db';
import { Library } from '../../src/lib/library.svelte';
import { HISTORY } from '../../src/lib/recall-history';
import { checked } from '../../src/lib/sync-files';
import { reconcile, type Rows } from '../../src/lib/sync-merge';
import type { Attempt, Item } from '../../src/lib/types';

const stamp = { createdAt: 1, updatedAt: 2 };
const attempt = (at: number, direction: Attempt['direction'] = 'listen'): Attempt => ({
  id: direction + at, at, revision: '0123456789abcdef', direction, grade: 'good',
  due: at + 86_400_000, stability: 1, difficulty: 2.5, state: 2,
});
const page = (data: Partial<Item> = {}): Rows => ({
  languages: [{ ...stamp, id: 'lang', sample: false, name: 'Test' }],
  lessons: [{ ...stamp, id: 'lesson', languageId: 'lang', sample: false, title: 'Kitchen', level: 'words', table: ['cup'] }],
  items: [{ ...stamp, id: 'cup', lessonId: 'lesson', order: 0, cue: 'Cup', expression: 'A', note: '', flagged: false,
    right: 3, missed: 1, mainClipId: null, image: null, ...data }],
  clips: [],
});

describe('personal recall in backups and cloud sync', () => {
  it('keeps legacy rows unchanged and rebuilds a bounded, chronological history without extra fields', () => {
    const read = (recall: unknown) => checkRows({ ...page(), items: [{ ...page().items[0], recall }] }, new Map()).items[0]!;
    expect(read(undefined)).not.toHaveProperty('recall');
    expect(read([attempt(2), { ...attempt(1), checked: true }])).toStrictEqual(page({ recall: [attempt(1), attempt(2)] }).items[0]);
    const many = Array.from({ length: HISTORY }, (_, i) => attempt(i + 1));
    expect(read([...many, ...many.map(({ at }) => attempt(at, 'say'))]).recall).toHaveLength(HISTORY * 2);
    const bad = [
      null, {}, [null], [attempt(1), attempt(1, 'say'), attempt(1)], [...many, attempt(HISTORY + 1)],
      ...[{ id: '../a' }, { direction: 'unknown' }, { grade: 'easy' }, { state: 4 }, { revision: 'ABC' },
        { at: 0 }, { at: -1 }, { at: 1.25 }, { due: 3 }, { due: 8e15 + 1 }, { due: 6.25 },
        { stability: 0 }, { stability: 0.0001 }, { stability: 36501 }, { difficulty: 0.99 }, { difficulty: 11 }, { difficulty: NaN },
      ].map(patch => [{ ...attempt(3), ...patch }]),
    ];
    for (const value of bad) expect(() => read(value)).toThrow(BackupError);
  });

  it('restores each attempt once regardless of which text is newer and keeps the speaker check separate', async () => {
    choose('glean-one');
    const library = new Library();
    await library.load();
    const archive = async (data: Partial<Item>) => new Uint8Array(await (await createBackup(page(data))).arrayBuffer());
    const original = await archive({ recall: [attempt(10)] });
    const other = await archive({ recall: [attempt(12, 'say')] });
    const correction = await archive({ expression: 'B', checked: { text: 'B', at: 4 }, updatedAt: 4 });
    expect((await readBackup(original)).items[0]?.recall).toStrictEqual([attempt(10)]);
    expect(await restoreBackup(library, original)).toMatchObject({ added: 1 });
    expect(await restoreBackup(library, other)).toMatchObject({ updated: 1 });
    expect(library.item('cup')?.checked).toBeUndefined();
    await restoreBackup(library, correction);
    const earlier = await archive({ recall: [attempt(11)] });
    expect(await restoreBackup(library, earlier)).toMatchObject({ updated: 1 });
    for (const file of [original, other, earlier]) {
      expect(await restoreBackup(library, file)).toEqual({ added: 0, updated: 0, copied: 0 });
    }
    const after = new Library();
    await after.load();
    expect(after.item('cup')).toStrictEqual(page({ expression: 'B', checked: { text: 'B', at: 4 }, updatedAt: 4,
      recall: [attempt(10), attempt(11), attempt(12, 'say')] }).items[0]);
    const unrelated = new Store('glean-two');
    expect(await unrelated.one('items', 'cup')).toBeUndefined();
    await unrelated.close();
  });

  it('converges for concurrent reviews, including same-time attempts, without compounding grades or crowding out speaking', () => {
    const common = attempt(1, 'say');
    const base = page({ recall: [common] });
    const listens = Array.from({ length: HISTORY }, (_, i) => attempt(i + 2));
    const local = page({ recall: [common, ...listens] });
    const last = { ...listens.at(-1)!, id: 'independent', grade: 'again' as const, state: 3 as const };
    const remote = page({ flagged: true, recall: [common, last] });
    const result = reconcile(base, local, remote);
    expect(result.conflicts).toBe(0);
    expect(result.rows).toStrictEqual(page({ flagged: true, recall: [common, ...listens.slice(1), last] }));
    expect(reconcile(base, remote, local).rows).toStrictEqual(result.rows);
    expect(checked({ version: 1, rows: result.rows, files: [] }).rows).toStrictEqual(result.rows);
    expect(reconcile(base, result.rows, remote).rows).toStrictEqual(result.rows);
  });

  it('keeps conflicting lessons and their grades independent', () => {
    const local = page({ expression: 'B', recall: [attempt(1)] });
    const remote = page({ expression: 'C', recall: [attempt(2)] });
    const { conflicts, rows } = reconcile(page(), local, remote);
    expect(conflicts).toBe(1);
    expect(rows.items.find(item => item.id === 'cup')).toEqual(local.items[0]);
    expect(rows.items.find(item => item.id !== 'cup')).toMatchObject({ expression: 'C', recall: [attempt(2)] });
  });
});
