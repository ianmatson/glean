import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createBackup, readBackup, restoreBackup } from '../../src/lib/backup';
import { openLarge, packLarge, type Entry } from '../../src/lib/large-backup';
import { LIMITS, sha256, type Rows } from '../../src/lib/library-format';
import { Changed, choose, current, Store } from '../../src/lib/db';
import { Library } from '../../src/lib/library.svelte';
import { saveBackup } from '../../src/lib/save';

const MiB = 1024 ** 2;
const base = { createdAt: 1, updatedAt: 2 };
const type = 'audio/mp4';
const rows = (ids: string[]): Rows => ({
  languages: [{ ...base, id: 'lang', name: 'Example', sample: false }],
  lessons: [{ ...base, id: 'lesson', languageId: 'lang', level: 'stories', sample: false, title: 'Story', table: [] }],
  items: [{ ...base, id: 'word', lessonId: 'lesson', order: 0, cue: '', expression: 'Example', note: '', image: null, flagged: false, mainClipId: null, right: 0, missed: 0 }],
  clips: ids.map(id => ({ ...base, id: 'clip-' + id, itemId: 'word', media: { kind: 'blob', id }, source: 'recorded', seconds: 5 })),
});

async function fixture() {
  const media: Entry[] = [];
  const files: Blob[] = [];
  for (const n of [1, 2]) {
    const data = new Uint8Array([n, n, n]);
    files.push(new Blob([data]));
    media.push({ id: 'sound-' + n, size: data.length, type, sha256: await sha256(data) });
  }
  return packLarge(rows(media.map(file => file.id)), media, files);
}

const bytes = async (file: Blob) => new Uint8Array(await file.arrayBuffer());
const damage = (file: Blob) => new Blob([file.slice(0, -1), new Uint8Array([255])]);

let library: Library;
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  globalThis.IDBKeyRange = IDBKeyRange;
  choose('glean-backup-tests');
  await current().close();
  library = new Library();
  await library.load();
});

describe('large backups', () => {
  it('round trips a large File in ranges, with one publication and the original media identities', async () => {
    const lesson = await library.createLesson({ language: 'Example', title: 'Session', level: 'stories' });
    const part = new Uint8Array(16 * MiB + 1);
    const first = await library.addTelling(lesson, new Blob([part], { type }), 'recorded', 800);
    part[part.length - 1] = 9;
    const second = await library.addTelling(lesson, new Blob([part], { type }), 'recorded', 800);
    const snapshot = await current().rows();
    const output = await createBackup(library);
    expect(output.size).toBeGreaterThan(32 * MiB);
    const input = new File([output], 'library.glean');
    const slice = vi.spyOn(input, 'slice');
    const whole = vi.spyOn(input, 'arrayBuffer');
    await current().close();
    globalThis.indexedDB = new IDBFactory();
    const target = new Library();
    await target.load();
    const before = current().stage.bind(current());
    const stage = vi.spyOn(current(), 'stage').mockImplementation(async (blob, parts) => {
      await before(blob, parts);
      expect((await current().rows()).clips).toHaveLength(0);
    });
    try {
      expect(await restoreBackup(target, input)).toMatchObject({ added: 2 });
      expect(await current().rows()).toEqual(snapshot);
      expect(whole).not.toHaveBeenCalled();
      expect(stage).toHaveBeenCalledTimes(2);
      for (const [from, to] of slice.mock.calls) expect(to! - from!).toBeLessThanOrEqual(part.length);
      expect(await current().keys('meta', 'incoming:')).toEqual([]);
      for (const id of [first, second]) {
        const ref = target.clipsOf(id)[0]!.media;
        if (ref.kind !== 'blob') throw new Error('Missing media');
        const saved = (await current().one('blobs', ref.id))!;
        expect(saved.data.byteLength).toBe(part.length);
        expect(new Uint8Array(saved.data).at(-1)).toBe(id === first ? 0 : 9);
      }
      expect((await new Store('glean-other').rows()).clips).toHaveLength(0);
    } finally {
      stage.mockRestore();
    }
  });

  it('addresses the final file beyond 4 GiB in a 5 GiB archive without reserving that much RAM', async () => {
    // Every 4 MiB part points at the same immutable backing store.
    const source = new Uint8Array(4 * MiB);
    const repeated = new Blob([source]);
    const size = repeated.size;
    const hash = await sha256(source);
    const files = Array<Blob>(1280).fill(repeated);
    const entries = files.map((_, i) => ({ id: 'recording-' + i, size, type, sha256: hash }));
    const tail = new Uint8Array([7, 1, 2]);
    entries.push({ id: 'last', size: tail.length, type, sha256: await sha256(tail) });
    files.push(new Blob([tail]));
    const archive = await packLarge(rows(entries.map(e => e.id)), entries, files);
    expect(archive.size).toBeGreaterThan(5 * 1024 ** 3);
    const listing = (await openLarge(archive))!;
    expect(listing.media.size).toBe(1281);
    // Node 24 aborts in native code on slice offsets beyond UINT32_MAX.
    // Supply those three bytes there, and still assert the exact range.
    const slice = vi.spyOn(archive, 'slice');
    if (parseInt(process.versions.node) < 26) slice.mockReturnValueOnce(files.at(-1)!);
    expect(await listing.read(listing.media.get('last')!)).toEqual(tail);
    expect(slice).toHaveBeenCalledWith(archive.size - tail.length, archive.size);
  });

  it('checks every original on repeat restores, including media already present, from bytes or a File', async () => {
    const archive = await fixture();
    const data = await bytes(archive);
    expect((await readBackup(data)).media.get('sound-1')!.data).toEqual(new Uint8Array([1, 1, 1]));
    await restoreBackup(library, data);
    expect(await restoreBackup(library, archive)).toEqual({ added: 0, copied: 0, updated: 0 });
    expect(await current().all('blobs')).toHaveLength(2);
    await expect(restoreBackup(library, damage(archive))).rejects.toThrow(/has changed/);
    expect(await current().all('blobs')).toHaveLength(2);
  });

  it('keeps both versions of a recording with an ID collision and deduplicates repeat restores', async () => {
    await restoreBackup(library, await fixture());
    const data = new Uint8Array([3, 3, 3]);
    const entry = { id: 'sound-1', size: data.length, type, sha256: await sha256(data) };
    const other = await packLarge(rows([entry.id]), [entry], [new Blob([data])]);
    await restoreBackup(library, other);
    await restoreBackup(library, other);
    const files = await current().all('blobs');
    expect(library.clipsOf('word')).toHaveLength(3);
    expect(files.map(file => new Uint8Array(file.data)[0]).sort()).toEqual([1, 2, 3]);
    expect(new Uint8Array((await current().one('blobs', entry.id))!.data)).toEqual(new Uint8Array([1, 1, 1]));
    expect(await current().keys('meta', 'incoming:')).toEqual([]);
  });

  it('rejects forged lengths, missing and unexpected bytes, and corrupt metadata before staging', async () => {
    const source = await fixture();
    const changed = await bytes(source);
    changed[90] = changed[90]! ^ 1;
    const invalid = [
      source.slice(0, 7),
      source.slice(0, -1),
      new Blob([source, 'extra']),
      new Blob([source.slice(0, 7), 'ffffffff', source.slice(15)]),
      new Blob([changed]),
    ];
    for (const file of invalid) await expect(restoreBackup(library, file)).rejects.toThrow(/damaged/);
    expect(await current().all('blobs')).toEqual([]);
    expect(library.lessons).toEqual([]);
  });

  it('rejects bad references, duplicate IDs, reserved IDs and invalid media types even with a valid checksum', async () => {
    const source = await fixture();
    const data = await bytes(source);
    const length = parseInt(new TextDecoder().decode(data.slice(7, 15)), 16);
    const body = JSON.parse(new TextDecoder().decode(data.slice(79, 79 + length)));
    for (const changed of [
      { ...body, languages: [] },
      { ...body, media: [body.media[0], body.media[0]] },
      { ...body, media: [{ ...body.media[0], id: 'draft-x' }, body.media[1]] },
      { ...body, media: [{ ...body.media[0], type: 'text/html' }, body.media[1]] },
      { ...body, media: [{ ...body.media[0], size: LIMITS.file + 1 }, body.media[1]] },
    ]) {
      const index = new TextEncoder().encode(JSON.stringify(changed));
      const file = new Blob([source.slice(0, 7), index.length.toString(16).padStart(8, '0'), await sha256(index), index, source.slice(79 + length)]);
      await expect(restoreBackup(library, file)).rejects.toThrow(/damaged/);
    }
    expect(await current().all('blobs')).toEqual([]);
    expect(library.lessons).toEqual([]);
  });

  it('rolls back a corrupt last recording without leaving the first staged', async () => {
    const file = await fixture();
    await expect(restoreBackup(library, damage(file))).rejects.toThrow(/has changed/);
    expect(await current().keys('meta', 'incoming:')).toEqual([]);
    expect(await current().all('blobs')).toEqual([]);
    expect(library.languages).toEqual([]);
    expect(await restoreBackup(library, file)).toMatchObject({ added: 1 });
  });

  it('preserves another tab’s changes when they race publication, then safely retries', async () => {
    const file = await fixture();
    const before = current().stage.bind(current());
    const stage = vi.spyOn(current(), 'stage').mockImplementationOnce(async (blob, parts) => {
      await before(blob, parts);
      await current().commit([{ store: 'languages', put: { ...base, id: 'new', name: 'Another', sample: false } }]);
    });
    try {
      await expect(restoreBackup(library, file)).rejects.toBeInstanceOf(Changed);
      expect(await current().keys('meta', 'incoming:')).toEqual([]);
      expect(await current().all('blobs')).toEqual([]);
      expect((await current().rows()).languages.map(row => row.id)).toEqual(['new']);
      await restoreBackup(library, file);
      expect(library.languages.map(row => row.id).sort()).toEqual(['lang', 'new']);
    } finally {
      stage.mockRestore();
    }
  });

  it('reclaims a fully staged recording after a crash without storing it twice', async () => {
    const file = await fixture();
    await current().stage({ id: 'sound-1', type, data: new Uint8Array([1, 1, 1]).buffer }, []);
    await current().close();
    await restoreBackup(library, file);
    expect(await current().keys('blobs', '')).toEqual(['sound-1', 'sound-2']);
    expect(await current().keys('meta', 'incoming:')).toEqual([]);
  });

  it('rolls back low-device-storage failures and can retry when there is room', async () => {
    const file = await fixture();
    const store = current();
    const save = store.stage.bind(store);
    const full = new DOMException('Full', 'QuotaExceededError');
    const stage = vi.spyOn(store, 'stage').mockImplementationOnce(save).mockRejectedValueOnce(full);
    try {
      await expect(restoreBackup(library, file)).rejects.toBe(full);
      expect((await store.rows()).lessons).toEqual([]);
      expect(await store.all('blobs')).toEqual([]);
      expect(await store.keys('meta', 'incoming:')).toEqual([]);
      expect(await restoreBackup(library, file)).toMatchObject({ added: 1 });
    } finally {
      stage.mockRestore();
    }
  });

  it('refuses a mixed export if another tab edits the library during the save', async () => {
    await restoreBackup(library, await fixture());
    const mark = vi.spyOn(current(), 'version').mockResolvedValueOnce('newer-write-id');
    try {
      await expect(saveBackup()).rejects.toBeInstanceOf(Changed);
    } finally {
      mark.mockRestore();
    }
  });

  it('accepts legacy ZIP Files and refuses an oversized ZIP before reading the body', async () => {
    const id = await library.createLanguage('Example');
    const file = new File([await createBackup(library)], 'legacy.glean');
    await library.deleteLanguage(id);
    await restoreBackup(library, file);
    expect(library.language(id)?.name).toBe('Example');
    const large = new Blob([file, ...Array(256).fill(new Blob([new Uint8Array(4 * MiB)]))]);
    const read = vi.spyOn(large, 'arrayBuffer');
    await expect(restoreBackup(library, large)).rejects.toThrow(/too large/);
    expect(read).not.toHaveBeenCalled();
  });
});
