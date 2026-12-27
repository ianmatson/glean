import { describe, expect, it } from 'vitest';
import { reconcile, type Rows } from '../../src/lib/sync-merge';
import { isChecked, type Item, type Line, type MediaRef } from '../../src/lib/types';

const stamp = { createdAt: 1, updatedAt: 2 };
const blob = (id: string): MediaRef => ({ kind: 'blob', id });
const empty = (): Rows => ({ languages: [], lessons: [], items: [], clips: [] });
const item = (id: string, data: Partial<Item> = {}): Item => ({
  id, lessonId: 'lesson', order: 0, cue: 'Cup', expression: 'A', note: '', flagged: false, right: 3, missed: 1,
  mainClipId: null, image: null, ...stamp, ...data,
});
const line = (id: string, text: string): Line => ({ id, text, at: null, marks: [], checkedAt: null });
const page = (): Rows => ({
  languages: [{ id: 'lang', sample: false, name: 'First', ...stamp }],
  lessons: [{ id: 'lesson', languageId: 'lang', sample: false, title: 'Kitchen', level: 'words', table: ['a'], ...stamp }],
  items: [item('a', { mainClipId: 'take', image: blob('picture') })],
  clips: [{ id: 'take', itemId: 'a', media: blob('recording'), source: 'recorded', seconds: 2, ...stamp }],
});

function record(rows: Rows, name: string) {
  rows.clips.push({ ...rows.clips[0]!, id: name, media: blob(name) });
  rows.items[0]!.mainClipId = name;
}

describe('three-way library sync', () => {
  it('does not guess identity from names or lose a language with no lessons', () => {
    const local = page();
    local.languages.push({ ...local.languages[0]!, id: 'another' });
    const remote = page();
    remote.languages.push({ ...remote.languages[0]!, id: 'third' });
    const result = reconcile(empty(), local, remote);
    expect(result.rows.languages.map((row) => row.id)).toEqual(['another', 'lang', 'third']);
    expect(result.rows.items).toEqual(local.items);
    expect(result.conflicts).toBe(0);
  });

  it('merges a language rename with independent fields, cards and new recordings despite clock skew', () => {
    const local = page();
    const remote = page();
    local.languages[0]!.name = 'Renamed';
    local.lessons[0]!.photos = [blob('here')];
    local.items[0]!.note = 'Local';
    local.items[0]!.updatedAt = 900;
    remote.lessons[0]!.photos = [blob('there')];
    remote.lessons[0]!.title = 'Breakfast';
    remote.items[0]!.expression = 'B';
    remote.items[0]!.checked = { text: 'B', at: 3 };
    for (const [rows, name] of [[local, 'b'], [remote, 'c']] as const) {
      rows.lessons[0]!.table.push(name);
      rows.items.push(item(name));
      record(rows, name);
    }
    const before = structuredClone([local, remote]);
    const { rows, conflicts, copies } = reconcile(page(), local, remote);
    expect([local, remote]).toEqual(before);
    expect(conflicts).toBe(0);
    expect(copies.size).toBe(0);
    expect(rows.languages[0]?.name).toBe('Renamed');
    expect(rows.lessons[0]).toMatchObject({ title: 'Breakfast', table: ['a', 'b', 'c'], photos: [blob('here'), blob('there')] });
    expect(rows.items.map(({ id }) => id)).toEqual(['a', 'b', 'c']);
    expect(rows.items[0]).toMatchObject({ note: 'Local', expression: 'B', checked: { text: 'B', at: 3 }, updatedAt: 900, mainClipId: 'b' });
    expect(rows.clips.map(({ id }) => id)).toEqual(['b', 'c', 'take']);
  });

  it('adds concurrent practice deltas, even identical ones, without manufacturing checks or counting a restored backup twice', () => {
    const local = page();
    const remote = page();
    local.items[0]!.right++;
    remote.items[0]!.right++;
    local.items[0]!.missed += 2;
    remote.items[0]!.missed++;
    const { rows } = reconcile(page(), local, remote);
    expect(rows.items[0]).toMatchObject({ right: 5, missed: 4 });
    expect(isChecked(rows.items[0]!)).toBe(false);
    expect(reconcile(empty(), local, remote).rows.items[0]).toMatchObject({ right: 4, missed: 3 });
    expect(reconcile(rows, rows, rows).rows).toEqual(rows);
  });

  it('propagates deletions at each level, on either device', () => {
    const changed = page();
    changed.clips = [];
    changed.items[0]!.mainClipId = null;
    for (const remove of [() => {}, () => { changed.items = []; changed.lessons[0]!.table = []; },
      () => { changed.lessons = []; }, () => { changed.languages = []; }]) {
      remove();
      expect(reconcile(page(), page(), changed).rows).toEqual(changed);
      expect(reconcile(page(), changed, page()).rows).toEqual(changed);
    }
  });

  it('retains the parent language and all recordings when an edited lesson would be deleted', () => {
    const changed = page();
    changed.items[0]!.note = 'Last note';
    expect(reconcile(page(), changed, empty()).rows).toEqual(changed);
    expect(reconcile(page(), empty(), changed).rows).toEqual(changed);
    changed.items[0]!.note = '';
    changed.items[0]!.updatedAt++;
    expect(reconcile(page(), empty(), changed).rows).toEqual(empty());
  });

  it('cannot attach independent speaker confirmation to a new spelling', () => {
    const local = page();
    local.items[0]!.expression = 'B';
    const remote = page();
    remote.items[0]!.checked = { text: 'A', at: 7 };
    const { rows, conflicts, copies } = reconcile(page(), local, remote);
    expect(conflicts).toBe(1);
    expect(rows.items.find((row) => row.id === 'a')).toEqual(local.items[0]);
    const other = rows.items.find((row) => row.id !== 'a')!;
    expect(other.expression).toBe('A');
    expect(isChecked(other)).toBe(true);
    expect(rows.lessons.find((row) => row.id === other.lessonId)?.table).toEqual([other.id]);
    expect([...copies.values()].sort()).toEqual(['picture', 'recording']);
    expect(reconcile(rows, rows, rows)).toEqual({ rows, conflicts: 0, copies: new Map() });
  });

  it('keeps a fresh check if both changed to the same spelling and one verified it', () => {
    const base = page();
    base.items[0]!.checked = { text: 'A', at: 7 };
    const local = page();
    const remote = page();
    local.items[0]!.expression = remote.items[0]!.expression = 'B';
    local.items[0]!.checked = { text: 'B', at: 8 };
    remote.items[0]!.checked = null;
    const { conflicts, rows } = reconcile(base, local, remote);
    expect(conflicts).toBe(0);
    expect(rows.items[0]!.checked).toEqual({ text: 'B', at: 8 });
  });

  it('preserves independent imports where a recording key belongs to different clips', () => {
    const local = page();
    const remote = page();
    remote.lessons[0]!.id = 'other';
    remote.lessons[0]!.table = [];
    remote.items[0] = item('b', { lessonId: 'other', mainClipId: 'second' });
    remote.clips[0] = { ...remote.clips[0]!, itemId: 'b', id: 'second' };
    const { rows, conflicts, copies } = reconcile(empty(), local, remote);
    expect(conflicts).toBe(1);
    expect(rows.clips).toHaveLength(2);
    expect(rows.clips.find(clip => clip.id === 'take')).toEqual(local.clips[0]);
    expect([...copies.values()]).toEqual(['recording']);
    expect(reconcile(rows, rows, rows).rows).toEqual(rows);
  });

  it('combines changes on different transcript lines, keeping incompatible changes to one line intact', () => {
    const base = page();
    base.items[0]!.kind = 'telling';
    base.items[0]!.lines = [line('first', 'A'), line('second', 'B')];
    const local = structuredClone(base);
    const remote = structuredClone(base);
    local.items[0]!.lines![0]!.checkedAt = 24;
    remote.items[0]!.lines![1]!.text = 'C';
    const { rows, conflicts } = reconcile(base, local, remote);
    expect(conflicts).toBe(0);
    expect(rows.items[0]!.lines).toMatchObject([{ checkedAt: 24 }, { text: 'C' }]);
    remote.items[0]!.lines![0]!.text = 'D';
    const divergent = reconcile(base, local, remote);
    expect(divergent.conflicts).toBe(1);
    expect(divergent.rows.items.find(({ id }) => id !== 'a')?.lines).toMatchObject([{ text: 'D', checkedAt: null }, { text: 'C' }]);
  });

  it('isolates both complete versions including the table, routine, story links and every mutable media key', () => {
    const base = page();
    base.lessons[0]!.photos = [blob('scene')];
    base.lessons[0]!.passes = [{ id: 'pass', name: 'Questions' }];
    base.items.push(item('a-pass', { stepId: 'a', passId: 'pass' }));
    const where = { itemId: 'telling', lineId: 'line', context: 'Here', at: 2 };
    const asset: MediaRef = { kind: 'asset', path: '/table/glass.jpg' };
    base.items.push(item('telling', { kind: 'telling', lines: [{ ...line('line', 'Here'), marks: [{ id: 'mark', from: 0, to: 4, itemId: 'kept' }] }] }));
    base.items.push(item('kept', { origin: where, image: asset }));
    const local = structuredClone(base);
    const remote = structuredClone(base);
    local.items[0]!.note = 'Here';
    remote.items[0]!.note = 'There';
    record(remote, 'remote-only');
    const { rows, conflicts, copies } = reconcile(base, local, remote);
    expect(conflicts).toBe(1);
    expect(rows.lessons).toHaveLength(2);
    const lesson = rows.lessons.find(({ id }) => id !== 'lesson')!;
    const others = rows.items.filter(({ lessonId }) => lessonId === lesson.id);
    const step = others.find(({ note }) => note === 'There')!;
    const pass = lesson.passes![0]!;
    const telling = others.find(({ kind }) => kind === 'telling')!;
    const kept = others.find(({ origin }) => origin)!;
    const words = telling.lines![0]!;
    expect(lesson.table).toEqual([step.id]);
    expect(others.find(({ stepId }) => stepId)).toMatchObject({ id: step.id + '-' + pass.id, stepId: step.id, passId: pass.id });
    expect(kept.origin).toEqual({ ...where, itemId: telling.id, lineId: words.id });
    expect(kept.image).toEqual(asset);
    expect(words.marks[0]?.itemId).toBe(kept.id);
    const takes = rows.clips.filter(({ itemId }) => itemId === step.id);
    expect(takes).toHaveLength(2);
    expect(takes.find(({ id }) => id === step.mainClipId)).toBeDefined();
    const keys = [lesson.photos![0]!, step.image!, ...takes.map(({ media }) => media)].map((ref) => ref.kind === 'blob' ? ref.id : '');
    expect(new Set(keys)).toEqual(new Set(copies.keys()));
    expect(keys.map((id) => copies.get(id)).sort()).toEqual(['picture', 'recording', 'remote-only', 'scene']);
    expect(keys.every((id) => ![...copies.values()].includes(id))).toBe(true);
  });

  it('keeps a new recording when its routine pass was deleted elsewhere', () => {
    const base = page();
    base.lessons[0]!.passes = [{ id: 'pass', name: 'Questions' }];
    const local = page();
    local.lessons[0]!.passes = [];
    const remote = structuredClone(base);
    remote.items.push(item('a-pass', { stepId: 'a', passId: 'pass', mainClipId: 'new' }));
    remote.clips.push({ ...remote.clips[0]!, id: 'new', itemId: 'a-pass', media: blob('sound') });
    const { rows, conflicts, copies } = reconcile(base, local, remote);
    expect(conflicts).toBe(1);
    expect(rows.lessons).toHaveLength(2);
    expect(rows.clips).toHaveLength(3);
    expect([...copies.values()]).toContain('sound');
  });
});
