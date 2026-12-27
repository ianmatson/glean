import { createHash } from 'node:crypto';
import { open, writeFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { storageCopy } from '../../src/lib/storage-copy';
import { Accounts, ANA, BEN, LIMIT, storeOf } from './accounts';
import { activity, button, cutOff, expect, fakeMicrophone, fitsWidth, newLesson, paste, position, recordingSeconds, signIn, signOut, test, tone } from './helpers';

const state = (page: Page) => page.getByRole('status', { name: 'Sync', exact: true });
const is = (page: Page, now: string) => expect(state(page)).toHaveAttribute('data-state', now, { timeout: 12_000 });
const meter = (page: Page) => page.getByRole('meter', { name: storageCopy.label });
const warning = (page: Page) => page.getByRole('status', { name: storageCopy.label });
const old = (page: Page) => page.getByText(storageCopy.lastKnown);
const link = (page: Page) => page.locator('header a[data-sync]');

test('Settings shows how much cloud storage is used, apart from what this device holds', async ({ page, accounts: { cloud } }) => {
  cloud.used = 1.5e9;
  await page.goto('/#/settings');
  await is(page, 'synced');
  await expect(meter(page)).toHaveAttribute('aria-valuetext', '1.5 GB of 5.4 GB');
  await expect(page.getByText('1.5 GB of 5.4 GB')).toBeVisible();
  await expect(page.getByRole('region', { name: 'This device' }).getByText(/ used$/)).toBeVisible();
  await expect(warning(page)).toHaveCount(0);
  await expect(old(page)).toHaveCount(0);
  await fitsWidth(page);
});

for (const [level, short, reached] of [['low', 0.7999, 0.8], ['critical', 0.9499, 0.95]] as const) {
  test(`it warns from ${reached * 100}%, in Settings and beside the sync status`, async ({ page, accounts: { cloud } }) => {
    cloud.used = Math.floor(LIMIT * short);
    await newLesson(page);
    await page.goto('/#/settings');
    await is(page, 'synced');
    await expect(meter(page)).toBeVisible();
    await expect(page.getByText(storageCopy[level])).toHaveCount(0);
    cloud.used = Math.ceil(LIMIT * reached);
    await button(page, 'Sync now').click();
    await expect(warning(page)).toHaveText(storageCopy[level]);
    await fitsWidth(page);
    // It still says that everything is synced, because it is.
    await page.goto('/#/library');
    await expect(link(page)).toHaveAccessibleName(new RegExp(`^Synced ?\\. ${storageCopy[level]} Sync settings$`));
    await expect(link(page)).toHaveAttribute('data-storage', level);
    await fitsWidth(page);
    await link(page).click();
    await expect(warning(page)).toHaveText(storageCopy[level]);
  });
}

test('what’s known is kept for later, and says it may be old while offline or paused', async ({ page, context, accounts: { cloud } }) => {
  cloud.used = Math.ceil(LIMIT * 0.85);
  await page.goto('/#/settings');
  await is(page, 'synced');
  await expect(old(page)).toHaveCount(0);
  await button(page, 'Pause').click();
  await is(page, 'paused');
  await expect(old(page)).toBeVisible();
  await page.reload();
  await is(page, 'paused');
  await expect(meter(page)).toHaveAttribute('aria-valuetext', '4.6 GB of 5.4 GB');
  await expect(old(page)).toBeVisible();
  await expect(warning(page)).toHaveText(storageCopy.low);
  await button(page, 'Resume sync').click();
  await is(page, 'synced');
  await expect(old(page)).toHaveCount(0);
  await context.setOffline(true);
  await is(page, 'offline');
  await expect(old(page)).toBeVisible();
  await expect(meter(page)).toHaveAttribute('aria-valuetext', '4.6 GB of 5.4 GB');
});

test('one account never sees how much another one uses', async ({ page, accounts }) => {
  accounts.cooldown = 0;
  accounts.cloud.used = 3e9;
  await page.goto('/#/settings');
  await expect(meter(page)).toHaveAttribute('aria-valuetext', '3.0 GB of 5.4 GB', { timeout: 12_000 });
  await signOut(page);
  await page.route('**/api/sync/head', () => {}); // no answer yet, so only what's kept here could show
  await signIn(page, accounts, BEN);
  await page.goto('/#/settings');
  await is(page, 'syncing');
  await expect(meter(page)).toHaveCount(0);
});

test('a recording that was cut off can be downloaded, and is still there afterwards', async ({ page }) => {
  await newLesson(page);
  await paste(page, 'Cup');
  await cutOff(page, storeOf(ANA), 'Cup', 2, Date.now());
  await page.goto('/#/');
  await page.reload();
  const rescue = page.getByRole('region', { name: 'A recording was cut off before it was saved' });
  await expect(rescue).toBeVisible();
  await fitsWidth(page);
  for (let i = 0; i < 2; i++) {
    const download = page.waitForEvent('download');
    await button(rescue, storageCopy.exportRecording).click();
    expect((await download).suggestedFilename()).toMatch(/^glean-\d+\.\w+$/);
  }
  await button(rescue, 'Keep it').click();
  await expect(page.getByText('The recording is safe.')).toBeVisible();
});

test.describe('a take that goes on for more than an hour', () => {
  /** An hour goes by at once. What's recorded on either side of it is real, and sounds different. */
  const anHour = (page: Page) => page.evaluate(() => {
    for (const tone of (window as unknown as { tones?: OscillatorNode[] }).tones ?? []) tone.frequency.value = 880;
    const now = performance.now.bind(performance);
    performance.now = () => now() + 3_601_000;
  });

  /** Tells sounds apart by what's in them. Two recordings can be exactly as big as each other. */
  async function listenClosely(page: Page) {
    await page.addInitScript(() => {
      const tones: OscillatorNode[] = [];
      const heard: string[] = [];
      Object.assign(window, { tones, heard });
      const { start } = OscillatorNode.prototype;
      OscillatorNode.prototype.start = function (when) {
        tones.push(this);
        start.call(this, when);
      };
      const files = new Map<string, Blob>();
      const { createObjectURL } = URL;
      URL.createObjectURL = (file: Blob) => {
        const url = createObjectURL.call(URL, file);
        files.set(url, file);
        return url;
      };
      const known = new WeakSet<HTMLMediaElement>();
      const { play } = HTMLMediaElement.prototype;
      HTMLMediaElement.prototype.play = function () {
        if (!known.has(this)) {
          known.add(this);
          let last = '';
          // Not just asked for: some of it has gone by.
          this.addEventListener('timeupdate', async () => {
            const file = files.get(this.src);
            if (!file || this.src === last || this.currentTime < 0.3) return;
            last = this.src;
            const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
            heard.push([...hash].map((byte) => byte.toString(16).padStart(2, '0')).join(''));
          });
        }
        return play.call(this);
      };
    });
  }
  const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: string[] }).heard);

  /** A checksum of the sound kept for each part of a story, by the name of the part. */
  const recordings = (page: Page) => page.evaluate(async (library) => {
    const finished = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await finished(indexedDB.open(library));
    const store = db.transaction(['items', 'clips', 'blobs']);
    const all = <T>(name: string) => finished<T[]>(store.objectStore(name).getAll());
    const [items, clips, blobs] = await Promise.all([all<{ cue: string; mainClipId: string }>('items'), all<{ id: string; media: { id: string } }>('clips'), all<{ id: string; data: ArrayBuffer }>('blobs')]);
    db.close();
    const entries = await Promise.all(items.map(async ({ cue, mainClipId }) => {
      const { media } = clips.find(({ id }) => id === mainClipId)!;
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', blobs.find(({ id }) => id === media.id)!.data));
      return [cue, [...hash].map((byte) => byte.toString(16).padStart(2, '0')).join('')];
    }));
    return Object.fromEntries(entries) as Record<string, string>;
  }, storeOf(ANA));
  const saved = (page: Page, n: number) => page.getByText(`${storageCopy.continuing} ${storageCopy.partSaved(n)}`);

  test('is kept in parts without stopping, and a story plays each of them', async ({ page }) => {
    await fakeMicrophone(page);
    await listenClosely(page);
    await newLesson(page, 'story');
    await button(page, 'Record').click();
    await expect.poll(() => recordingSeconds(page)).toBeGreaterThanOrEqual(2);
    await expect(page.getByText(storageCopy.continuing)).toHaveCount(0);
    await anHour(page);
    await expect(saved(page, 1)).toBeInViewport({ ratio: 1 });
    await fitsWidth(page);
    // The same take: its clock goes on, and so do its controls.
    const then = await recordingSeconds(page);
    expect(then).toBeGreaterThan(3600);
    await expect.poll(() => recordingSeconds(page)).toBeGreaterThan(then + 1);
    await button(page, 'Pause').click();
    await expect(saved(page, 1)).toBeVisible();
    await button(page, 'Carry on').click();
    await button(page, 'Stop and keep').click();
    const parts = page.getByRole('group', { name: 'Recordings', exact: true });
    await expect(parts.getByRole('button')).toHaveText(['First telling', 'Recording 2']);
    await expect(page.getByLabel('Name of this recording')).toHaveValue('Recording 2');
    await expect(page.getByText(storageCopy.continuing)).toHaveCount(0);

    const kept = await recordings(page);
    expect(Object.keys(kept).sort()).toEqual(['First telling', 'Recording 2']);
    expect(new Set(Object.values(kept)).size, 'two different recordings').toBe(2);
    // The second starts while the first may still be playing, and has to take its place.
    const played: string[] = [];
    for (const name of ['Recording 2', 'First telling']) {
      await button(parts, name).click();
      await expect(button(parts, name)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByLabel('Name of this recording')).toHaveValue(name);
      await button(page, 'Play').click();
      played.push(kept[name]!);
      await expect.poll(() => heard(page), `what played for ${name}`).toEqual(played);
      await expect.poll(async () => Number(await position(page).inputValue())).toBeGreaterThan(0.3);
    }
  });

  test('says so beside an item, whose parts become its takes', async ({ page }) => {
    await fakeMicrophone(page);
    await newLesson(page);
    await paste(page, 'Cup\nSpoon');
    await activity(page, 'Record').click();
    await button(page, 'Record').click();
    await expect.poll(() => recordingSeconds(page)).toBeGreaterThanOrEqual(1);
    await anHour(page);
    await expect(saved(page, 1)).toBeInViewport({ ratio: 1 });
    await expect(button(page, 'Stop and keep')).toBeEnabled();
    await fitsWidth(page);
    await button(page, 'Stop and keep').click();
    await expect(page.getByRole('timer')).toHaveCount(0);
    await button(page, 'Close').click();
    await button(page, 'Open Cup').click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('Take 1', { exact: true })).toBeVisible();
    await expect(sheet.getByText('Take 2', { exact: true })).toBeVisible();
  });
});

test.describe('a library too big for a zip', () => {
  const PIECE = 16 * 1024 ** 2 + 1;
  /** For whatever has to get through all of it. */
  const SLOW = { timeout: 30_000 };
  /** Every recording kept on this device: how long it is, how it ends, and a checksum of all of it. */
  const kept = (page: Page) => page.evaluate(async (library) => {
    const finished = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const db = await finished(indexedDB.open(library));
    const rows = await finished<{ type: string; data: ArrayBuffer }[]>(db.transaction('blobs').objectStore('blobs').getAll());
    db.close();
    const all = await Promise.all(rows.map(async ({ type, data }) => {
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      return { type, size: data.byteLength, end: [...new Uint8Array(data.slice(-4))], hash };
    }));
    return all.sort((a, b) => a.end[3]! - b.end[3]!);
  }, storeOf(ANA));

  async function paused(page: Page) {
    await page.goto('/#/settings');
    await is(page, 'synced');
    await button(page, 'Pause').click();
    await is(page, 'paused');
  }

  test('is saved as one file, and every byte is there once it’s restored elsewhere', async ({ page, browser }, info) => {
    test.setTimeout(120_000);
    // The browser reads these from disk. Sent as bytes, they'd be slow to arrive on a busy runner.
    const files: string[] = [];
    const expected: object[] = [];
    for (const n of [1, 2]) {
      const { buffer } = tone((PIECE - 44) / 8000);
      const end = [9, 8, 7, n];
      buffer.set(end, PIECE - 4);
      const file = info.outputPath(`long ${n}.wav`);
      await writeFile(file, buffer);
      files.push(file);
      expected.push({ type: expect.stringMatching(/^audio\/(x-)?wav$/), size: PIECE, end, hash: createHash('sha256').update(buffer).digest('hex') });
    }

    await newLesson(page);
    await paste(page, 'Cup\nSpoon');
    const lesson = page.url();
    await paused(page);
    await page.goto(lesson);
    await activity(page, 'Record').click();
    for (const [index, file] of files.entries()) {
      await page.getByLabel('Import').setInputFiles(file, SLOW);
      await expect(page.getByText('Imported')).toBeVisible(SLOW);
      await button(page, index ? 'Finish' : 'Next').click();
    }
    // Browsers have two names for a WAV file. Whichever it was is part of what has to come back.
    const original = await kept(page);
    expect(original).toEqual(expected);

    await page.goto('/#/settings');
    const download = page.waitForEvent('download', SLOW);
    await button(page, 'Save a backup file').click();
    const path = info.outputPath('large.glean');
    await (await download).saveAs(path);
    const file = await open(path);
    try {
      expect((await file.stat()).size).toBeGreaterThan(2 * PIECE);
      const start = Buffer.alloc(7);
      await file.read(start, 0, 7, 0);
      expect(start.toString(), 'the format for large libraries').toBe('GLEAN3\n');
    } finally {
      await file.close();
    }

    const context = await browser.newContext();
    try {
      await Accounts.in(context);
      const other = await context.newPage();
      await paused(other);
      expect(await kept(other)).toEqual([]);
      const input = other.getByLabel('Restore from a file');
      await input.setInputFiles(path, SLOW);
      await expect(other.getByText('Restored. 2 added.')).toBeVisible(SLOW);
      expect(await kept(other)).toEqual(original);
      await input.setInputFiles(path, SLOW);
      await expect(other.getByText('Everything in that backup is already here.')).toBeVisible(SLOW);
      expect(await kept(other)).toEqual(original);

      // And it plays, from the library it was restored to.
      await other.goto('/#/');
      await other.getByRole('link', { name: 'First words', exact: true }).click();
      await button(other, 'Open Cup').click();
      await other.evaluate(() => {
        const { play } = HTMLMediaElement.prototype;
        HTMLMediaElement.prototype.play = function () {
          this.addEventListener('timeupdate', () => { if (this.currentTime > 0 && this.duration > 2000) document.documentElement.dataset.heard = ''; });
          return play.call(this);
        };
      });
      await other.getByRole('dialog').getByRole('button', { name: /^(Hear|Play) .*Imported/ }).click();
      await expect(other.locator('html[data-heard]')).toBeAttached(SLOW);
    } finally {
      await context.close();
    }
  });
});
