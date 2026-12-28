import type { Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { immerseCopy as copy } from '../../src/lib/immerse-copy';
import { ANA, storeOf } from './accounts';
import { button, expect, fitsWidth, test, tone } from './helpers';

/** Made up here, in the shape Immerse writes. The second lesson has no sound. */
function archive() {
  const files: Record<string, Uint8Array> = {};
  const lesson = (name: string, words: string[], sound = true) => words.forEach((word, i) => {
    const folder = `unknown/Level 1/Plan 01/${name}/0${i + 1} - ${word}`;
    files[`${folder}/01.lrc`] = strToU8(`[00:00.00]${word.toLowerCase()}`);
    if (sound) files[`${folder}/01.wav`] = new Uint8Array(tone(1 + i / 10).buffer);
  });
  lesson('01 - Kitchen', ['Cup', 'Pot']);
  lesson('02 - Garden', ['Leaf'], false);
  return { name: 'export.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) };
}
const stored = (page: Page) => page.evaluate(async (name) => {
  const finished = <T>(request: IDBRequest<T>) => new Promise<T>((resolve) => (request.onsuccess = () => resolve(request.result)));
  const db = await finished(indexedDB.open(name));
  const counts = await Promise.all(['languages', 'lessons', 'items', 'clips', 'blobs'].map((store) => finished(db.transaction(store).objectStore(store).count())));
  db.close();
  return counts.reduce((sum, count) => sum + count, 0);
}, storeOf(ANA));
const choose = (page: Page) => page.getByLabel(copy.chooseFile).setInputFiles(archive());

test('an Immerse export is only saved once its language and lessons are confirmed, and never twice', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: copy.title }).click();
  await choose(page);
  await expect(page.getByRole('heading', { level: 1, name: copy.lessonCount(2) })).toBeVisible();
  await expect(page.getByText(copy.missingRecordings(1)).first()).toBeVisible();
  await fitsWidth(page);

  // The archive doesn't say which language it is, and nobody may guess.
  await button(page, copy.import).click();
  await expect(page.getByLabel(copy.languageName)).toBeFocused();
  const garden = page.getByRole('checkbox', { name: /Garden/ });
  await garden.click();
  await expect(garden).not.toBeChecked();
  expect(await stored(page)).toBe(0);

  await page.getByLabel(copy.languageName).fill('Test language');
  await button(page, copy.import).click();
  await expect(page.getByText(copy.success(1))).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Test language');
  await expect(page.getByRole('link', { name: /Kitchen/ }).first()).toBeVisible();

  await page.goto('/#/settings');
  await page.getByRole('link', { name: copy.title }).click();
  await choose(page);
  await page.getByRole('combobox', { name: copy.selectLanguage }).selectOption('Test language');
  await expect(page.getByRole('checkbox', { name: /Kitchen/ })).toBeDisabled();
  await button(page, copy.import).click();
  await expect(page.getByText(copy.success(1))).toBeVisible();
  await expect(page.getByRole('link', { name: /Garden/ }).first()).toBeVisible();
});

// Someone went back halfway through, chose the same file again, and Glean fell over.
test('going back while lessons are being added asks first, and cancelling leaves nothing in the way of another try', async ({ page }) => {
  // Every recording after the first waits here, so the import is always halfway.
  await page.addInitScript(() => {
    const held = Object.assign(window, { held: true });
    const read = Blob.prototype.arrayBuffer;
    let sounds = 0;
    Blob.prototype.arrayBuffer = async function () {
      if (this.type.startsWith('audio/') && ++sounds > 1) while (held.held) await new Promise((resolve) => setTimeout(resolve, 10));
      return read.call(this);
    };
  });
  await page.goto('/');
  await page.getByRole('link', { name: copy.title }).click();
  await choose(page);
  await page.getByLabel(copy.languageName).fill('Test language');
  await button(page, copy.import).click();
  const bar = page.getByRole('progressbar');
  await expect(bar).toHaveAttribute('aria-valuenow', '50');

  const question = page.getByRole('dialog', { name: copy.confirmCancel });
  await page.goBack();
  await button(question, copy.keepImporting).click();
  await expect(question).toBeHidden();
  await expect(bar).toHaveAttribute('aria-valuenow', '50');

  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await button(question, copy.cancelImport).click();
  await page.evaluate(() => Object.assign(window, { held: false }));
  await expect(page.getByRole('heading', { level: 1, name: copy.lessonCount(2) })).toBeVisible();
  expect(await stored(page)).toBe(0);

  await button(page, copy.import).click();
  await expect(page.getByText(copy.success(2))).toBeVisible();
  await expect(page.getByRole('link', { name: /Kitchen/ }).first()).toBeVisible();
});
