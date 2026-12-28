// The real release artifact with a synthetic microphone and simulated email.
// Run separately from the browser suite so WebKit's service worker can run.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium, expect, webkit } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import { disconnectableApp } from '../../../infra/disconnectable-app.mjs';

const which = process.env.GLEAN_BROWSER ?? 'chromium';
assert.ok(['chromium', 'webkit'].includes(which));
const browser = which === 'webkit' ? webkit : chromium;

// The sample media alone could make a large download. Verify the learner's
// own offline take and make sure the export is independent of login identity.
async function checkExport(file, account) {
  const entries = unzipSync(await readFile(file));
  const text = strFromU8(entries['library.json']);
  assert.ok(!text.includes(account.email) && !text.includes(account.id));
  const { lessons, items, clips, media } = JSON.parse(text);
  const lesson = lessons.find(row => row.title === 'Kitchen');
  assert.ok(lesson);
  const own = new Set(items.filter(item => item.lessonId === lesson.id).map(item => item.id));
  const recorded = clips.filter(clip => own.has(clip.itemId) && clip.source === 'recorded');
  assert.equal(recorded.length, 1);
  const ref = recorded[0].media;
  assert.equal(ref.kind, 'blob');
  const bytes = entries['media/' + ref.id];
  assert.ok(bytes?.length, 'offline audio is missing');
  for (const entry of media) {
    assert.equal(createHash('sha256').update(entries['media/' + entry.id]).digest('hex'), entry.sha256);
  }
  return media.map(entry => entry.sha256).sort();
}

const microphone = () => {
  MediaDevices.prototype.getUserMedia = async () => {
    const context = new AudioContext();
    const tone = context.createOscillator();
    const output = context.createMediaStreamDestination();
    tone.connect(output);
    tone.start();
    return output.stream;
  };
};

test(which + ' restarts offline, records, exports and locks the local library at sign-out', { timeout: 90_000 }, async t => {
  const pair = await disconnectableApp(t);
  const profile = await mkdtemp(join(tmpdir(), 'glean-outage-'));
  let context;
  t.after(async () => {
    try { await context?.close(); } finally { await rm(profile, { recursive: true, force: true }); }
  });
  const problems = [];
  /** The browser itself, started afresh on the same profile. Nothing is carried over but what's on disk. */
  async function start() {
    await context?.close();
    context = await browser.launchPersistentContext(profile, {
      ...(which === 'chromium' && { channel: 'chrome' }),
      baseURL: pair.origin, viewport: { width: 1024, height: 768 }, reducedMotion: 'reduce', serviceWorkers: 'allow',
    });
    context.setDefaultTimeout(10_000);
    await context.addInitScript(microphone);
    return visit();
  }
  async function visit() {
    const page = await context.newPage();
    page.on('pageerror', (error) => problems.push(error.stack ?? String(error)));
    return page;
  }

  let page = await start();
  const button = (name) => page.getByRole('button', { name, exact: true });
  const heading = (name) => page.getByRole('heading', { name, exact: true });
  const reach = () => page.evaluate(() => fetch('/api/auth/session').then((r) => r.status, () => 'nothing'));
  const server = () => page.evaluate(async () => (await (await fetch('/api/auth/session')).json()).account);
  const picture = async (name, colour) => ({
    name, mimeType: 'image/jpeg',
    buffer: Buffer.from(await page.evaluate((fill) => {
      const c = document.createElement('canvas');
      c.width = 900;
      c.height = 900;
      const x = c.getContext('2d');
      x.fillStyle = fill;
      x.fillRect(0, 0, 900, 900);
      return c.toDataURL('image/jpeg').split(',')[1];
    }, colour), 'base64'),
  });

  // Signed in once, over the real Worker and its simulated mail.
  const enter = async (email) => {
    await page.getByLabel('Your email').fill(email);
    await button('Continue').click();
    await expect(heading('Check your email')).toBeVisible();
    await page.getByLabel('Six-digit code').fill(await pair.code());
    await expect(page.getByLabel('Six-digit code')).toHaveCount(0);
  };
  const record = async () => {
    await button('Record').click();
    await expect(page.getByRole('timer')).toBeVisible();
    await page.waitForTimeout(900);
    await button('Stop and keep').click();
    await expect(page.getByRole('timer')).toHaveCount(0);
  };
  const painted = (images) => expect.poll(() => images.evaluateAll((all) => all.length > 0 && all.every((image) => image.naturalWidth > 0))).toBe(true);
  await page.goto('/');
  await enter('outage@example.org');
  await page.getByLabel('Which language are you learning?').fill('Test language');
  await button('Begin').click();
  await button('Empty lesson').click();
  await page.getByLabel('Lesson name').fill('Kitchen');
  await page.getByLabel('Lesson name').press('Enter');
  await page.getByLabel('Add pictures').setInputFiles([await picture('red_cup.jpg', '#c33'), await picture('blue_pot.jpg', '#33c')]);
  await expect(page.locator('.words img')).toHaveCount(2);
  const lesson = `/${new URL(page.url()).hash}`;
  await page.goto('/#/settings');
  await expect(page.getByText('Ready to use offline')).toBeVisible({ timeout: 15_000 });
  const first = await server();
  assert.equal(first.email, 'outage@example.org');
  await expect(page.getByText('outage@example.org')).toBeVisible();

  // The server goes away.
  const gone = async () => {
    pair.disconnect();
    await assert.rejects(fetch(pair.origin), 'nothing answers at that address');
    assert.equal(await reach(), 'nothing', 'nor for the page');
  };
  await gone();
  await page.goto(lesson);
  await page.reload();
  await expect(page.getByLabel('Lesson name')).toHaveValue('Kitchen');
  await painted(page.locator('.words img'));

  // The whole browser closed and opened again, still without a server.
  page = await start();
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Kitchen', exact: true }).first()).toBeVisible();

  // Practice and export while still disconnected.
  await page.goto(lesson);
  await button('Add an expression').click();
  await page.getByLabel('Your reminder').fill('When someone leaves');
  await page.getByLabel('Your reminder').press('Enter');
  await expect(page.getByText('1 added.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('link', { name: /^Record/ }).click();
  await record();
  await expect(page.getByText('Take 1')).toBeVisible();
  await button('Hear it').click();
  await expect(button('Stop')).toBeVisible();
  await expect(button('Hear it')).toBeVisible();
  await page.goto('/#/sample');
  await expect(page.getByLabel('Lesson name')).toHaveValue('On the table');
  await button('Play Bread').click();
  await expect(button('Stop Bread')).toBeVisible();
  await expect(button('Play Bread')).toBeVisible();
  await painted(page.locator('.words img').first());
  await page.goto('/#/settings');
  await expect(page.getByText('You’re signed in')).toBeVisible();
  const download = page.waitForEvent('download');
  await button('Save a backup file').click();
  const file = await (await download).path();
  const offlineMedia = await checkExport(file, first);
  await page.goto(lesson);
  await page.reload();
  await expect(page.locator('.words').getByText('When someone leaves').first()).toBeVisible();

  // Reconnecting keeps the same account and library.
  pair.reconnect();
  await page.goto('/#/settings');
  await page.reload();
  await expect(page.getByText('outage@example.org')).toBeVisible();
  assert.deepEqual(await server(), first);
  await page.goto(lesson);
  await expect(page.locator('.words').getByText('When someone leaves').first()).toBeVisible();

  // Export a second time after the real browser recording and photos have
  // crossed the network. A fresh profile has no access to the source files.
  // Both libraries are new, so neither has to be asked to sync.
  async function syncsByItself(tab) {
    await tab.goto('/#/settings');
    await expect(tab.getByRole('status', { name: 'Sync', exact: true })).toHaveAttribute('data-state', 'synced', { timeout: 15_000 });
  }
  await syncsByItself(page);
  const second = await browser.launch(which === 'chromium' ? { channel: 'chrome' } : {});
  try {
    const fresh = await second.newContext({ baseURL: pair.origin, reducedMotion: 'reduce' });
    await fresh.addCookies(await context.cookies(pair.origin));
    const tab = await fresh.newPage();
    await syncsByItself(tab);
    const exported = tab.waitForEvent('download');
    await tab.getByRole('button', { name: 'Save a backup file' }).click();
    assert.deepEqual(await checkExport(await (await exported).path(), first), offlineMedia);
  } finally {
    await second.close();
  }

  // Signed out while it's gone. Locked at once, and the server hears of it before it lets anyone else in.
  await gone();
  await page.goto('/#/settings');
  await button('Sign out').click();
  // WebKit on CI once lost the mouse press here and left the dialog open. The keyboard goes to the button itself.
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Sign out', exact: true });
  await expect(confirm).toBeEnabled();
  await confirm.focus();
  await expect(confirm).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(heading('You’re signed out')).toBeVisible();
  await page.goto(lesson);
  await page.reload();
  await expect(heading('Welcome back')).toBeVisible();
  await expect(page.getByText('Kitchen')).toHaveCount(0);
  await page.getByLabel('Your email').fill('someone-else@example.org');
  await button('Continue').click();
  await expect(page.getByRole('alert')).toHaveText('Can’t reach Glean. Check your connection and try again.');
  pair.reconnect();
  assert.deepEqual(await server(), first, 'the cookie is still good, and still doesn’t open anything');
  await expect(page.getByLabel('Your email')).toBeVisible();
  await button('Continue').click();
  await expect(heading('Check your email')).toBeVisible();
  assert.equal(await server(), null, 'signed out there before anything else was asked');
  await page.getByLabel('Six-digit code').fill(await pair.code());
  await expect(page.getByLabel('Which language are you learning?')).toBeVisible();
  assert.equal((await server()).email, 'someone-else@example.org');
  await page.goto(lesson);
  await page.reload();
  await expect(page.getByLabel('Which language are you learning?')).toBeVisible(); // nothing of their own yet, so that comes first
  await expect(page.getByText('Kitchen')).toHaveCount(0);
  await page.getByLabel('Which language are you learning?').fill('Another language');
  await button('Begin').click();
  await button('Empty lesson').click();
  await expect(page.getByLabel('Lesson name')).toBeVisible();
  await page.goto(lesson);
  await expect(heading('That lesson isn’t on this device')).toBeVisible();
  await page.goto('/#/library');
  await expect(page.getByText('Kitchen')).toHaveCount(0);
  assert.deepEqual(problems, []);
});
