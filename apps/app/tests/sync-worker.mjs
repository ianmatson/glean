// Two separate browser databases and the production builds, with local
// D1, private R2 and simulated email. No server responses are mocked.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, expect, webkit } from '@playwright/test';
import { isolatedApp } from '../../../infra/local-app.mjs';

const which = process.env.GLEAN_BROWSER ?? 'chromium';
const status = page => page.getByRole('status', { name: 'Sync', exact: true });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const synced = page => expect(status(page)).toHaveAttribute('data-state', 'synced', { timeout: 20_000 });

test(which + ' syncs an existing library across two independent profiles, then catches up after an offline edit', { timeout: 90_000 }, async t => {
  const { url, call, code } = await isolatedApp(t);
  const browser = await (which === 'webkit' ? webkit.launch() : chromium.launch({ channel: 'chrome' }));
  t.after(() => browser.close());
  const email = 'sync@example.org';
  const sent = await call('code', '', { email });
  const verified = await call('verify', sent.headers.getSetCookie()[0].split(';')[0], { email, code: await code() });
  assert.equal(verified.status, 200);
  const { account } = await verified.json();
  const session = verified.headers.getSetCookie().find(line => line.startsWith('glean-session=')).split(';')[0].split('=')[1];
  const problems = [];
  const writes = [];
  async function open() {
    const context = await browser.newContext({ baseURL: url.origin, reducedMotion: 'reduce', serviceWorkers: 'block' });
    // Same authenticated account, no shared IndexedDB, service worker, or local storage.
    await context.addCookies([{ name: 'glean-session', value: session, url: url.origin, httpOnly: true, sameSite: 'Strict' }]);
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    page.on('request', request => {
      if (request.method() === 'PUT') writes.push(new URL(request.url()).pathname);
    });
    page.on('pageerror', error => problems.push(error.message));
    page.on('response', response => {
      if (response.url().includes('/api/sync/') && !response.ok()) problems.push(response.status() + ' on ' + response.request().method());
    });
    await page.goto('/#/settings');
    await expect(button(page, 'Turn on sync')).toBeVisible();
    return page;
  }
  async function enable(page) {
    await button(page, 'Turn on sync').click();
    await button(page.getByRole('dialog'), 'Turn on sync').click();
    await synced(page);
  }
  const phone = await open();
  const laptop = await open();
  // Synthetic legacy rows include a multiblock take and a separate unfinished
  // draft. Verify both the original bytes and the absence of the draft below.
  const digest = await phone.evaluate(async id => {
    const data = new Uint8Array(4 * 1024 * 1024 + 123).fill(17);
    data.set([18, 29, 105], data.length - 3);
    const stamp = { createdAt: 1, updatedAt: 1 };
    const db = await new Promise(resolve => {
      const req = indexedDB.open('glean-' + id);
      req.onsuccess = () => resolve(req.result);
    });
    const tx = db.transaction(['languages', 'lessons', 'items', 'clips', 'blobs'], 'readwrite');
    tx.objectStore('languages').put({ ...stamp, id: 'lang', name: 'Test', sample: false });
    tx.objectStore('lessons').put({ ...stamp, id: 'lesson', languageId: 'lang', title: 'Field trip', table: ['cup'], level: 'words', sample: false });
    tx.objectStore('items').put({ ...stamp, id: 'cup', order: 0, lessonId: 'lesson', cue: 'Cup', expression: 'A', checked: { text: 'A', at: 1 },
      note: '', image: null, flagged: false, mainClipId: 'clip', right: 2, missed: 1 });
    tx.objectStore('clips').put({ ...stamp, id: 'clip', itemId: 'cup', media: { kind: 'blob', id: 'audio' }, source: 'recorded', seconds: 4 });
    tx.objectStore('blobs').put({ id: 'audio', data: data.buffer, type: 'audio/mp4' });
    tx.objectStore('blobs').put({ id: 'draft-private-0', data: new ArrayBuffer(20), type: 'audio/mp4' });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject; });
    db.close();
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
  }, account.id);
  await phone.reload();
  await expect(button(phone, 'Turn on sync')).toBeVisible();
  assert.deepEqual(writes, [], 'no upload before consent');
  await enable(phone);
  await enable(laptop);
  const result = await laptop.evaluate(async id => {
    const db = await new Promise(resolve => {
      const req = indexedDB.open('glean-' + id);
      req.onsuccess = () => resolve(req.result);
    });
    const tx = db.transaction(['items', 'blobs']);
    const all = name => new Promise(resolve => {
      const req = tx.objectStore(name).getAll();
      req.onsuccess = () => resolve(req.result);
    });
    const [items, blobs] = await Promise.all([all('items'), all('blobs')]);
    db.close();
    return { items, ids: blobs.map(b => b.id), hash: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', blobs[0].data))) };
  }, account.id);
  assert.deepEqual(result.ids, ['audio']);
  assert.deepEqual(result.hash, digest);
  assert.equal(result.items[0].right, 2);
  assert.equal(result.items[0].checked.text, 'A');

  await laptop.goto('/#/lesson/lesson');
  await expect(laptop.getByLabel('Lesson name')).toHaveValue('Field trip');
  await laptop.context().setOffline(true);
  await laptop.getByLabel('Lesson name').fill('Edited offline');
  await laptop.getByLabel('Lesson name').press('Enter');
  await laptop.goto('/#/settings');
  await expect(status(laptop)).toHaveAttribute('data-state', 'offline');
  await laptop.context().setOffline(false);
  await synced(laptop);
  const check = phone.waitForResponse(response => response.url().endsWith('/api/sync/head'));
  await button(phone, 'Sync now').click();
  await check;
  await synced(phone);
  await phone.goto('/#/lesson/lesson');
  await expect(phone.getByLabel('Lesson name')).toHaveValue('Edited offline');
  assert.equal(writes.length, 4, 'two blocks of audio plus two revisions, no transfer of unchanged audio');

  // Sync paused on one device, concurrent edits to the same title.
  await button(laptop, 'Pause').click();
  await expect(status(laptop)).toHaveAttribute('data-state', 'paused');
  await laptop.reload();
  await expect(status(laptop)).toHaveAttribute('data-state', 'paused');
  async function rename(page, name) {
    await page.goto('/#/lesson/lesson');
    await page.getByLabel('Lesson name').fill(name);
    await page.getByLabel('Lesson name').press('Enter');
    await page.goto('/#/settings');
  }
  await rename(laptop, 'From laptop');
  const committed = page => page.waitForResponse(response => response.url().endsWith('/api/sync/commit') && response.ok());
  const firstCommit = committed(phone);
  await rename(phone, 'From phone');
  await firstCommit;
  await synced(phone);
  await expect(status(laptop)).toHaveAttribute('data-state', 'paused');
  const secondCommit = committed(laptop);
  await button(laptop, 'Resume sync').click();
  await secondCommit;
  await synced(laptop);
  const incoming = phone.waitForResponse(response => response.url().endsWith('/api/sync/head'));
  await button(phone, 'Sync now').click();
  await incoming;
  await synced(phone);
  for (const page of [laptop, phone]) {
    const restored = await page.evaluate(async id => {
      const db = await new Promise(resolve => {
        const req = indexedDB.open('glean-' + id);
        req.onsuccess = () => resolve(req.result);
      });
      const tx = db.transaction(['lessons', 'clips', 'blobs']);
      const read = name => new Promise(resolve => {
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => resolve(req.result);
      });
      const [lessons, clips, blobs] = await Promise.all(['lessons', 'clips', 'blobs'].map(read));
      db.close();
      return { names: lessons.map(row => row.title).sort(), keys: new Set(clips.map(row => row.media.id)).size,
        complete: clips.every(c => blobs.some(b => b.id === c.media.id && b.data.byteLength === 4 * 1024 * 1024 + 123)) };
    }, account.id);
    assert.deepEqual(restored, { names: ['From laptop', 'From phone (conflict copy)'], keys: 2, complete: true });
  }
  assert.equal(writes.length, 6, 'conflict copy references existing cloud media');
  assert.deepEqual(problems, []);
});
