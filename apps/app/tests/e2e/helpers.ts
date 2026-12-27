import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { expect, test as base, type Locator, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { Accounts, ANA, storeOf, type Person } from './accounts';

/**
 * Everyone who opens Glean has an account. Unless a test is about signing in, this browser still has Ana's cookie.
 * Any script error on any screen fails the test, and so does anything the page's own policy refused to load.
 * On the phone and the iPad every press is a finger's, which does things in another order than a mouse. The
 * other tablet is used with a mouse, as with a trackpad.
 */
export const test = base.extend<{ person: Person | null; accounts: Accounts }>({
  person: [ANA, { option: true }],
  accounts: [async ({ context, person }, use) => use(await Accounts.in(context, person)), { auto: true }],
  page: async ({ page }, use, { project }) => {
    if (project.name !== 'tablet') {
      const locators = Object.getPrototypeOf(page.locator('body')) as Locator;
      locators.click = locators.tap;
    }
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.stack ?? String(error)));
    page.on('console', (message) => message.type() === 'error' && !/Failed to load resource/.test(message.text()) && problems.push(message.text()));
    await use(page);
    expect(problems).toEqual([]);
  },
});
export { expect };

/** A generated tone in place of a microphone. Recording, storage and playback stay real. */
export async function fakeMicrophone(page: Page) {
  await page.addInitScript(() => {
    MediaDevices.prototype.getUserMedia = async () => {
      const context = new AudioContext();
      const tone = context.createOscillator();
      const output = context.createMediaStreamDestination();
      tone.connect(output);
      tone.start();
      return output.stream;
    };
  });
}

interface Sounds {
  /** How big the file of each sound was, in the order they were started. */
  played: number[];
  going: number;
  /** How many were ever going at once. */
  most: number;
  rate: number;
}

/** Keeps track of what's played, which nothing on the screen may give away. */
export async function listenIn(page: Page) {
  await page.addInitScript(() => {
    // Sounds play from memory, so an address says nothing about which one it is. Sizes do.
    const sizes = ((window as unknown as { sizes: Map<string, number> }).sizes = new Map<string, number>());
    const { createObjectURL } = URL;
    URL.createObjectURL = (file: Blob) => {
      const url = createObjectURL.call(URL, file);
      sizes.set(url, file.size);
      return url;
    };
    const going = new Set<HTMLMediaElement>();
    const known = new WeakSet<HTMLMediaElement>();
    const sounds: Sounds = { played: [], going: 0, most: 0, rate: 1 };
    (window as unknown as { sounds: Sounds }).sounds = sounds;
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      const real = () => sizes.has(this.src);
      const change = (on: boolean) => () => {
        if (on && real()) going.add(this);
        else going.delete(this);
        sounds.going = going.size;
        sounds.most = Math.max(sounds.most, going.size);
        sounds.rate = this.playbackRate;
      };
      if (!known.has(this)) {
        known.add(this);
        this.addEventListener('playing', change(true));
        for (const end of ['pause', 'ended', 'emptied']) this.addEventListener(end, change(false));
      }
      if (real()) sounds.played.push(sizes.get(this.src)!);
      return play.call(this);
    };
  });
}
export const sounds = (page: Page) => page.evaluate(() => (window as unknown as { sounds: Sounds }).sounds);
const SAMPLE = ['Lime', 'Glass', 'Spoon', 'Sugar', 'Bottle', 'Bread'];
const sizeOf = (name: string, type: string) => statSync(`public/table/${name.toLowerCase()}.${type}`).size;
/** Everything played so far from the sample, by name. */
export async function heard(page: Page) {
  const names = new Map(SAMPLE.map((name) => [sizeOf(name, 'wav'), name]));
  return (await sounds(page)).played.flatMap((size) => names.get(size) ?? []);
}
/** Which of these has this picture from the sample, or -1. Nothing on the screen may say so. */
export const whichShows = (choices: Locator, name: string) => choices.evaluateAll((all, size) => {
  const { sizes } = window as unknown as { sizes: Map<string, number> };
  return all.findIndex((choice) => sizes.get(choice.querySelector('img')?.src ?? '') === size);
}, sizeOf(name, 'jpg'));

/** Real JPEG bytes, drawn in the page. */
export async function picture(page: Page, name: string, colour: string, width = 2400) {
  const base64 = await page.evaluate(([fill, w]) => {
    const canvas = document.createElement('canvas');
    canvas.width = Number(w);
    canvas.height = 1200;
    const context = canvas.getContext('2d')!;
    context.fillStyle = String(fill);
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg').split(',')[1]!;
  }, [colour, width]);
  return { name, mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') };
}

/** The size of every picture kept on this device. */
export const storedPictures = (page: Page) => page.evaluate(async (library) => {
  const finished = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const db = await finished(indexedDB.open(library));
  const rows = await finished<{ type: string; data: ArrayBuffer }[]>(db.transaction('blobs').objectStore('blobs').getAll());
  db.close();
  const pictures = rows.filter(({ type }) => type.startsWith('image/'));
  return Promise.all(pictures.map(async ({ type, data }) => {
    const { width, height } = await createImageBitmap(new Blob([data], { type }));
    return [width, height];
  }));
}, storeOf(ANA));

/** A real WAV file of a steady tone. */
export function tone(seconds: number, name = 'tone.wav') {
  const rate = 8000;
  const size = Math.round(seconds * rate);
  const bytes = Buffer.alloc(44 + size);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(36 + size, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate, 28);
  bytes.writeUInt16LE(1, 32);
  bytes.writeUInt16LE(8, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(size, 40);
  for (let i = 0; i < size; i++) bytes[44 + i] = 128 + Math.round(40 * Math.sin((i / rate) * 440 * 2 * Math.PI));
  return { name, mimeType: 'audio/wav', buffer: bytes };
}

/** The way in for anyone: an address, then the code that was sent there. */
export async function signIn(page: Page, accounts: Accounts, { email } = ANA) {
  await page.getByLabel('Your email').fill(email);
  await button(page, 'Continue').click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.getByLabel('Six-digit code').fill(accounts.inbox.at(-1)!.code);
  await expect(page.getByLabel('Six-digit code')).toHaveCount(0);
}
export async function signOut(page: Page) {
  await page.goto('/#/settings');
  await button(page, 'Sign out').click();
  await button(page.getByRole('dialog'), 'Sign out').click();
  await expect(page.getByRole('heading', { name: 'You’re signed out' })).toBeVisible();
}

const NEW = { words: 'Empty lesson', routine: 'Your own routine', story: 'Your own story' };
/** From the very first screen to an empty lesson. */
export async function newLesson(page: Page, kind: keyof typeof NEW = 'words') {
  await page.goto('/');
  await page.getByLabel('Which language are you learning?').fill('Test language');
  await page.getByRole('button', { name: 'Begin' }).click();
  await page.getByRole('button', { name: NEW[kind] }).click();
  await expect(page.getByLabel('Lesson name')).toBeVisible();
}

/** Adds expressions, or steps, by pasting them. A tab sits between a reminder and what's said. */
export async function paste(page: Page, list: string) {
  await page.getByRole('button', { name: 'Paste a list' }).click();
  await page.getByLabel('One on each line').fill(list);
  await page.getByRole('button', { name: /^Add \d+$/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** One of the activities on a lesson's page. */
export const activity = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(`^${name}`) });
export const tiles = (page: Page) => page.getByRole('group', { name: 'The table' }).locator('.tile');
export const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true });
export const position = (page: Page) => page.getByRole('slider', { name: 'Position' });

/** A busy runner can miss an entire second between two assertions. */
export async function recordingSeconds(page: Page) {
  const clock = await page.getByRole('timer').innerText();
  expect(clock).toMatch(/^\d+:[0-5]\d$/);
  return clock.split(':').reduce((total, unit) => total * 60 + Number(unit), 0);
}

/** Records for a moment, then keeps it. */
export async function record(page: Page, label = 'Record', time = 900) {
  await button(page, label).click();
  await expect(page.getByRole('timer')).toBeVisible();
  await page.waitForTimeout(time);
  await button(page, 'Stop and keep').click();
  await expect(page.getByRole('timer')).toHaveCount(0);
}

export async function restore(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }) {
  await page.goto('/#/settings');
  await page.getByLabel('Restore from a file').setInputFiles(file);
}

export async function fitsWidth(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

/** What a crash leaves of a recording for an item: a copy of what was said so far, and a note of where it was going. */
export const cutOff = (page: Page, library: string, cue: string, seconds: number, at: number) => page.evaluate(async ([name, cue, seconds, at, sound]) => {
  const finished = <T>(request: IDBRequest<T>) => new Promise<T>((resolve) => (request.onsuccess = () => resolve(request.result)));
  const db = await finished(indexedDB.open(name));
  const change = db.transaction(['items', 'blobs', 'meta'], 'readwrite');
  const { id: itemId, lessonId } = (await finished<{ id: string; lessonId: string; cue: string }[]>(change.objectStore('items').getAll())).find((item) => item.cue === cue)!;
  const id = `cut-${at}`;
  change.objectStore('blobs').put({ id: `draft-${id}-0`, type: 'audio/wav', data: Uint8Array.from(atob(sound), (letter) => letter.charCodeAt(0)).buffer });
  change.objectStore('meta').put({ id: `recording-draft:${id}`, value: JSON.stringify({ lessonId, itemId, id, type: 'audio/wav', parts: 1, seconds, at }) });
  await new Promise((done) => (change.oncomplete = done));
  db.close();
}, [library, cue, seconds, at, tone(seconds).buffer.toString('base64')] as const);

/** A library as the first release kept it. A story was a row of cards then, with a whole transcript on one of them. */
function firstLibrary() {
  const row = (id: string, extra: object) => ({ id, createdAt: 1767600000000, updatedAt: 1767600000000, ...extra });
  const item = (id: string, lessonId: string, order: number, extra: object) => row(id, { lessonId, order, cue: '', expression: '', note: '', image: null, flagged: false, mainClipId: null, right: 0, missed: 0, ...extra });
  const files = { trip: tone(9).buffer, cup: tone(1).buffer, cup2: tone(2).buffer };
  const clip = (id: keyof typeof files, itemId: string, seconds: number | null, later = 0) => row(`clip-${id}`, { itemId, media: { kind: 'blob', id }, source: 'recorded', seconds, createdAt: 1767600000000 + later });
  const rows = {
    languages: [row('language', { name: 'Test language', sample: false })],
    lessons: [
      row('kitchen', { languageId: 'language', title: 'Kitchen', level: 'words', table: ['pot', 'cup', 'spoon'], sample: false }),
      row('trip', { languageId: 'language', title: 'The trip home', level: 'stories', table: [], sample: false }),
    ],
    items: [
      item('cup', 'kitchen', 0, { cue: 'Cup', expression: 'kikombe', flagged: true, mainClipId: 'clip-cup' }),
      item('pot', 'kitchen', 1, { cue: 'Pot' }),
      item('spoon', 'kitchen', 2, { cue: 'Spoon' }),
      item('plate', 'kitchen', 3, { cue: 'Plate' }),
      item('train', 'trip', 0, { cue: 'On the train', expression: 'We left early.\nThe river was high.\n\nThen we slept.', note: 'Which river?' }),
      item('walk', 'trip', 1, { cue: 'Walking home' }),
    ],
    clips: [clip('cup', 'cup', 1), clip('cup2', 'cup', 2, 60_000), clip('trip', 'train', 9)],
  };
  return { rows, files };
}

/** The backup it wrote of that. */
export function firstRelease() {
  const { rows, files } = firstLibrary();
  const media = Object.entries(files).map(([id, data]) => ({ id, type: 'audio/wav', sha256: createHash('sha256').update(data).digest('hex') }));
  const body = { format: 'glean-backup', version: 1, exportedAt: '2026-01-05T08:00:00.000Z', ...rows, media };
  const zip = zipSync({ 'library.json': strToU8(JSON.stringify(body)), ...Object.fromEntries(Object.entries(files).map(([id, data]) => [`media/${id}`, new Uint8Array(data)])) }, { level: 0 });
  return { name: 'first-release.glean', mimeType: 'application/zip', buffer: Buffer.from(zip) };
}

/** Leaves that library in the browser as the first release did, before there were accounts. Under an account's own name, it's one from before new libraries synced by themselves. */
export async function usedBefore(page: Page, name = 'glean') {
  const { rows, files } = firstLibrary();
  await page.goto('/licenses.txt'); // the same place, without opening Glean
  await page.evaluate(async ([name, library, sounds]) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => ['languages', 'lessons', 'items', 'clips', 'blobs', 'meta'].forEach((store) => open.result.createObjectStore(store, { keyPath: 'id' }));
    await new Promise((done) => (open.onsuccess = done));
    const change = open.result.transaction(open.result.objectStoreNames, 'readwrite');
    for (const [store, kept] of Object.entries(library)) kept.forEach((row) => change.objectStore(store).put(row));
    for (const [id, base64] of Object.entries(sounds)) change.objectStore('blobs').put({ id, type: 'audio/wav', data: Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0)).buffer });
    await new Promise((done) => (change.oncomplete = done));
    open.result.close();
  }, [name, rows as Record<string, object[]>, Object.fromEntries(Object.entries(files).map(([id, data]) => [id, data.toString('base64')]))] as const);
}
