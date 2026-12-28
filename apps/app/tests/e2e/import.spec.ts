import { expect, test, type Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { immerseCopy as copy } from '../../src/lib/immerse-copy';

/** Nobody real. */
const ANA = { id: '6b1f0a52-3c7d-4e2b-9a40-0d5e8c1f2a31', email: 'ana@example.org' };

/** Made up here, in the shape Immerse writes: a lesson with two recordings. Importing never decodes them. */
function archive() {
  const files: Record<string, Uint8Array> = {};
  for (const [i, word] of ['Cup', 'Pot'].entries()) {
    const folder = `unknown/Level 1/Plan 01/01 - Kitchen/0${i + 1} - ${word}`;
    files[`${folder}/01.lrc`] = strToU8(`[00:00.00]${word.toLowerCase()}`);
    files[`${folder}/01.wav`] = strToU8(`The sound of ${word}`);
  }
  return { name: 'export.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) };
}

/** How many rows and files Ana's library holds on this device. */
const stored = (page: Page) => page.evaluate(async (name) => {
  const finished = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const db = await finished(indexedDB.open(name));
  const counts = await Promise.all(['languages', 'lessons', 'items', 'clips', 'blobs'].map((store) => finished(db.transaction(store).objectStore(store).count())));
  db.close();
  return counts.reduce((sum, count) => sum + count, 0);
}, `glean-${ANA.id}`);

// Someone went back halfway through, chose the same file again, and Glean fell over.
test('going back while lessons are being added asks first, and cancelling leaves nothing in the way of another try', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.stack ?? String(error)));
  // Ana is signed in, and nothing syncs.
  await page.route('**/api/**', (route) => (route.request().url().endsWith('/api/auth/session') ? route.fulfill({ json: { account: ANA } }) : route.fulfill({ status: 503, json: { error: 'unavailable' } })));
  // Once the first recording is stored, nothing more is read from the ZIP, so the import is always halfway.
  await page.addInitScript(() => {
    const held = Object.assign(window, { held: true });
    const { add } = IDBObjectStore.prototype;
    const read = Blob.prototype.arrayBuffer;
    let stored = false;
    IDBObjectStore.prototype.add = function (...row) {
      stored ||= this.name === 'blobs';
      return add.apply(this, row);
    };
    Blob.prototype.arrayBuffer = async function () {
      while (stored && held.held) await new Promise((resolve) => setTimeout(resolve, 10));
      return read.call(this);
    };
  });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const question = page.getByRole('dialog', { name: copy.confirmCancel });
  const bar = page.getByRole('progressbar');

  await page.goto('/');
  await page.getByRole('link', { name: copy.title }).tap();
  await page.getByLabel(copy.chooseFile).setInputFiles(archive());
  await page.getByLabel(copy.languageName).fill('Test language');
  await button(copy.import).tap();
  await expect(bar).toHaveAttribute('aria-valuenow', '50');

  await page.goBack();
  await question.getByRole('button', { name: copy.keepImporting }).tap();
  await expect(question).toBeHidden();
  await expect(bar).toHaveAttribute('aria-valuenow', '50');

  await page.getByRole('link', { name: 'Back', exact: true }).tap();
  await question.getByRole('button', { name: copy.cancelImport }).tap();
  await page.evaluate(() => Object.assign(window, { held: false }));
  await expect(page.getByRole('heading', { level: 1, name: copy.lessonCount(1) })).toBeVisible();
  expect(await stored(page)).toBe(0);

  await button(copy.import).tap();
  await expect(page.getByText(copy.success(1))).toBeVisible();
  await expect(page.getByRole('link', { name: /Kitchen/ }).first()).toBeVisible();
  expect(problems).toEqual([]);
});
