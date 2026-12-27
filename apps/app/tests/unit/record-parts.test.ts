import { afterEach, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { storageCopy } from '../../src/lib/storage-copy';

const encoders: Encoder[] = [];
class Encoder {
  static isTypeSupported() { return true; }
  state = 'inactive';
  mimeType = 'audio/mp4';
  ondataavailable!: (event: { data: Blob }) => void;
  onstop!: () => void;
  onpause!: () => void;
  onresume!: () => void;
  start() {
    this.state = 'recording';
    encoders.push(this);
  }
  emit(body: string | Blob) { this.ondataavailable({ data: typeof body === 'string' ? new Blob([body]) : body }); }
  pause() { this.state = 'paused'; this.onpause(); }
  resume() { this.state = 'recording'; this.onresume(); }
  stop() { this.state = 'inactive'; }
  flush() {
    expect(this.state).toBe('inactive');
    this.emit('end');
    this.onstop();
  }
}

async function setup(story = false) {
  vi.resetModules();
  encoders.length = 0;
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', undefined);
  const stopped = vi.fn();
  const track = { stop: stopped, addEventListener: vi.fn() };
  const tracks = () => [track];
  const stream = { getTracks: tracks, getAudioTracks: tracks };
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => stream } });
  vi.stubGlobal('MediaRecorder', Encoder);
  vi.stubGlobal('AudioContext', class {
    resume = async () => {};
    close = async () => {};
    createAnalyser = () => ({ getByteTimeDomainData() {} });
    createMediaStreamSource = () => ({ connect() {} });
  });
  const db = await import('../../src/lib/db');
  db.choose('glean-test');
  const { library, Library } = await import('../../src/lib/library.svelte');
  const { recorder } = await import('../../src/lib/recorder.svelte');
  await library.load();
  const lessonId = await library.createLesson({ language: 'A', title: 'Test', level: story ? 'stories' : 'words' });
  const itemId = story ? null : await library.addItem(lessonId, { cue: 'One' });
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  await recorder.start({ lessonId, itemId });
  expect(recorder.phase).toBe('recording');
  return { db, library, Library, recorder, lessonId, itemId, stopped, advance: (seconds: number) => (now += 1000 * seconds) };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('finalizes complete stories in order even if the second encoder flushes first', async () => {
  const { recorder, db, advance, stopped, Library, lessonId } = await setup(true);
  advance(1800);
  const first = encoders[0]!;
  first.emit('first');
  recorder.pause();
  advance(4000);
  expect(encoders).toHaveLength(1);
  recorder.resume();
  advance(1800);
  first.emit('part');
  expect(stopped).not.toHaveBeenCalled();
  expect(encoders).toHaveLength(2);
  const second = encoders[1]!;
  advance(7);
  second.emit('second');
  const saving = recorder.stop();
  second.flush();
  expect(recorder.busy).toBe(true);
  first.flush();
  const last = await saving;
  expect(last).toBeTruthy();
  expect(stopped).toHaveBeenCalledOnce();
  expect(recorder.busy).toBe(false);
  expect(await db.current().metadata('recording-draft')).toEqual([]);
  expect(await db.current().keys('blobs', 'draft-')).toEqual([]);
  const next = new Library();
  await next.load();
  const items = next.tellingsOf(lessonId);
  expect(items).toHaveLength(2);
  expect(items[1]!.id).toBe(last);
  const clips = items.map(item => next.mainClip(item)!);
  expect(clips.map(clip => clip.seconds)).toEqual([3600, 7]);
  const audio = await Promise.all(clips.map(async clip => {
    if (clip.media.kind !== 'blob') throw Error();
    return new TextDecoder().decode((await db.readOne('blobs', clip.media.id))!.data);
  }));
  expect(audio).toEqual(['firstpartend', 'secondend']);
});

it('identifies equal-length parts by their content across sync, backup and restore', async () => {
  const { recorder, advance, library, Library, db, lessonId } = await setup(true);
  advance(3600);
  encoders[0]!.emit('one');
  encoders[0]!.flush();
  advance(10);
  encoders[1]!.emit('two');
  const saving = recorder.stop();
  encoders[1]!.flush();
  await saving;

  const { localManifest } = await import('../../src/lib/sync-files');
  const { createBackup, restoreBackup, sha256 } = await import('../../src/lib/backup');
  const digests = await Promise.all(['oneend', 'twoend'].map(s => sha256(new TextEncoder().encode(s))));
  async function check(target: InstanceType<typeof Library>) {
    const store = db.current();
    const manifest = await localManifest(store, await store.version(), new AbortController().signal);
    expect(manifest.files.map(file => file.size)).toEqual([6, 6]);
    const ordered = target.tellingsOf(lessonId).map(item => {
      const media = target.mainClip(item)!.media;
      if (media.kind !== 'blob') throw new Error('Missing recording');
      return manifest.files.find(file => file.id === media.id)!.hashes[0];
    });
    expect(ordered).toEqual(digests);
  }
  await check(library);
  const archive = await createBackup(library);
  await db.current().close();
  vi.stubGlobal('indexedDB', new IDBFactory());
  const restored = new Library();
  await restored.load();
  await restoreBackup(restored, archive);
  await check(restored);
});

it('rotates on size before the timer, keeps a short tail, and cleans drafts atomically', { timeout: 20_000 }, async () => {
  const { recorder, advance, db, library, itemId } = await setup();
  advance(20);
  const data = new Blob([new Uint8Array(32 * 1024 ** 2)]);
  encoders[0]!.emit(data);
  expect(encoders).toHaveLength(2);
  encoders[0]!.flush();
  await vi.waitFor(() => expect(recorder.savedParts).toBe(1), { timeout: 15_000 });
  expect(await db.current().metadata('recording-draft')).toEqual([]);
  expect(library.clipsOf(itemId!)).toHaveLength(1);
  advance(0.1);
  const saving = recorder.stop();
  encoders[1]!.flush();
  expect(await saving).toBe(library.item(itemId!)!.mainClipId);
  expect(library.clipsOf(itemId!)).toHaveLength(2);
  expect(recorder.rescued).toBeNull();
});

it('keeps the first part if the next encoder cannot start', async () => {
  const { recorder, library, advance } = await setup();
  vi.spyOn(Encoder.prototype, 'start').mockImplementationOnce(() => { throw new Error(); });
  advance(3600);
  encoders[0]!.emit('recording');
  encoders[0]!.flush();
  await recorder.stop();
  expect(recorder.error).toBe(storageCopy.failed);
  expect(library.clips).toHaveLength(1);
  expect(recorder.busy).toBe(false);
});

it('keeps a failed automatic save recoverable and stops the next recorder safely', async () => {
  const { recorder, library, db, advance } = await setup();
  vi.spyOn(library, 'addClip').mockRejectedValueOnce(new DOMException('Full', 'QuotaExceededError'));
  advance(3600);
  encoders[0]!.emit('first');
  encoders[0]!.flush();
  await vi.waitFor(() => expect(encoders[1]!.state).toBe('inactive'));
  encoders[1]!.flush();
  expect(await recorder.stop()).toBeNull();
  expect(recorder.rescued?.sound?.size).toBe(8);
  expect(await db.current().metadata('recording-draft')).toHaveLength(1);
  await recorder.keepRescued();
  expect(library.clips).toHaveLength(2);
  expect(await db.current().metadata('recording-draft')).toHaveLength(0);
});

it('does not put an oversized delayed flush into the library or drop its recovery copy', async () => {
  vi.doMock('../../src/lib/library-format', async importOriginal => ({
    ...await importOriginal<typeof import('../../src/lib/library-format')>(), LARGEST_FILE: 2,
  }));
  const { recorder, library, advance } = await setup();
  advance(10);
  const result = recorder.stop();
  encoders[0]!.flush();
  expect(await result).toBeNull();
  await expect(recorder.keepRescued()).rejects.toThrow(storageCopy.tooLong);
  vi.doUnmock('../../src/lib/library-format');
  expect(library.clips).toHaveLength(0);
  expect(recorder.rescued?.sound?.size).toBe(3);
});
