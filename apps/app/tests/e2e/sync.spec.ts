import type { Page, Route } from '@playwright/test';
import { button, expect, fitsWidth, newLesson, paste, signIn, test as base } from './helpers';

/**
 * Somewhere for this one device to sync to, answering by the rules of `apps/api`. What two devices do to each other is
 * tried on the real thing, in `sync-worker.mjs`.
 */
class Cloud {
  /** What it was asked for, in order. */
  asked: string[] = [];
  /** The status it answers with instead, while there's something wrong. */
  refuses = 0;
  /** Set, it keeps the next revision waiting until then. */
  until: Promise<void> | undefined;
  #revision = 0;
  #parts: string[] = [];
  #receipt: string | null = null;
  #blocks = new Set<string>();

  answer = async (route: Route) => {
    const request = route.request();
    const [what, hash = ''] = new URL(request.url()).pathname.split('/').slice(3);
    this.asked.push(what!);
    if (this.refuses) return route.fulfill({ status: this.refuses, json: { error: 'refused' } });
    if (what === 'head') return route.fulfill({ json: { revision: this.#revision, parts: this.#parts, receipt: this.#receipt } });
    if (what === 'blocks') {
      this.#blocks.add(hash);
      return route.fulfill({ status: 204 });
    }
    const { hashes, revision, write, parts } = request.postDataJSON() as { hashes: string[]; revision: number; write: string; parts: string[] };
    if (what === 'missing') return route.fulfill({ json: { missing: hashes.filter((other) => !this.#blocks.has(other)) } });
    await this.until;
    if (revision !== this.#revision) return route.fulfill({ status: 409, json: { error: 'conflict' } });
    [this.#parts, this.#receipt] = [parts, write];
    return route.fulfill({ json: { revision: ++this.#revision } });
  };
}

const test = base.extend<{ cloud: Cloud }>({
  cloud: [async ({ context }, use) => {
    const cloud = new Cloud();
    // Someone may close the tab before the answer is there.
    await context.route('**/api/sync/**', (route) => cloud.answer(route).catch(() => {}));
    await use(cloud);
  }, { auto: true }],
});

const state = (page: Page) => page.getByRole('status', { name: 'Sync', exact: true });
const is = (page: Page, now: string) => expect(state(page)).toHaveAttribute('data-state', now, { timeout: 12_000 });

/** From a lesson with two words in it to a library that syncs. */
async function syncing(page: Page) {
  await newLesson(page);
  await paste(page, 'Cup\nSpoon');
  await page.goto('/#/settings');
  await button(page, 'Turn on sync').click();
  await button(page.getByRole('dialog'), 'Turn on sync').click();
}

test('nothing leaves the device until someone agrees, and the focus stays with the button', async ({ page, cloud }) => {
  await newLesson(page);
  await paste(page, 'Cup\nSpoon');
  await page.goto('/#/');
  await page.getByRole('link', { name: /^Sync off/ }).click();
  await is(page, 'off');
  const [ask, sheet] = [button(page, 'Turn on sync'), page.getByRole('dialog')];
  for (const no of [() => button(sheet, 'Not now').press('Enter'), () => page.keyboard.press('Escape')]) {
    await ask.press('Enter');
    await expect(sheet).toContainText('Glean will upload 1 lesson');
    await no();
    await expect(page.locator('dialog')).toHaveCount(0); // gone, not just going
    await expect(ask).toBeFocused();
  }
  // Nor does what's changed after that, however long it's left.
  await page.getByLabel('Name of Test language').fill('Another language');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(3200);
  await page.reload();
  await is(page, 'off');
  expect(cloud.asked).toEqual([]);

  await ask.press('Enter');
  await button(sheet, 'Turn on sync').press('Enter');
  await is(page, 'synced');
  expect(cloud.asked).toContain('commit');
  await expect(button(page, 'Sync now')).toBeFocused();
  await button(page, 'Pause').press('Enter');
  await is(page, 'paused');
  await expect(button(page, 'Resume sync')).toBeFocused();
});

test('it never says it’s up to date while something is still on its way', async ({ page, cloud }) => {
  await syncing(page);
  await is(page, 'synced');
  const said = await state(page).evaluateHandle((node: HTMLElement) => {
    const all: string[] = [];
    new MutationObserver(() => all.push(node.dataset.state!)).observe(node, { attributeFilter: ['data-state'] });
    return all;
  });
  const commits = () => cloud.asked.filter((what) => what === 'commit').length;
  const name = page.getByLabel(/^Name of /);
  let release = () => {};
  cloud.until = new Promise((done) => (release = done));
  await name.fill('Second name');
  await page.keyboard.press('Tab');
  await expect.poll(commits, { timeout: 8000 }).toBe(2);
  // Something else changes while that's being sent.
  await name.fill('Third name');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(400);
  cloud.until = undefined;
  release();
  await expect.poll(commits, { timeout: 8000 }).toBe(3);
  await is(page, 'synced');
  const all = await said.jsonValue();
  expect(all.at(-1)).toBe('synced');
  expect(all.slice(0, -1)).not.toContain('synced');
});

test('a device with nothing on it says where lessons from another one are', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Sync them in Settings' }).click();
  await button(page, 'Turn on sync').click();
  await expect(page.getByRole('dialog')).toContainText('Glean will download your library');
  await button(page.getByRole('dialog'), 'Turn on sync').click();
  await is(page, 'synced');
  await expect(state(page)).toContainText('No lessons to download.');
  await page.goto('/#/');
  await expect(page.getByText('No synced lessons yet.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sync settings' })).toBeVisible();
});

test('a session that ended while syncing picks up again after signing in', async ({ page, accounts, cloud }) => {
  accounts.cooldown = 0;
  await syncing(page);
  await is(page, 'synced');
  [accounts.person, cloud.refuses] = [null, 401];
  await button(page, 'Sync now').click();
  await expect(page.getByRole('heading', { name: 'Sign in again' })).toBeVisible();
  cloud.refuses = 0;
  await signIn(page, accounts);
  await is(page, 'synced');
});

test.describe('on a small phone', () => {
  test.beforeEach(async ({ page }, { project }) => {
    test.skip(project.name !== 'phone', 'Only a phone is ever this small.');
    await page.setViewportSize({ width: 320, height: 454 });
  });

  test('there’s room to read what sync does, and both answers stay in reach', async ({ page }) => {
    await page.goto('/#/settings');
    await button(page, 'Turn on sync').click();
    const sheet = page.getByRole('dialog');
    const answers = [button(sheet, 'Not now'), button(sheet, 'Turn on sync')];
    for (const answer of answers) await expect(answer).toBeInViewport({ ratio: 1 });
    await sheet.getByText('Pausing sync on this device').scrollIntoViewIfNeeded();
    await expect(sheet.getByText('Pausing sync on this device')).toBeInViewport({ ratio: 1 });
    for (const answer of answers) await expect(answer).toBeInViewport({ ratio: 1 });
    await fitsWidth(page);
  });

  for (const [what, status, name, says, short] of [
    ['the account is full', 507, 'full', 'Your account is out of space', 'Account full'],
    ['the server is in trouble', 500, 'error', 'Sync isn’t working right now', 'Not synced'],
    ['the phone is full', 0, 'deviceFull', 'This device is out of space', 'Device full'],
  ] as const) {
    test(`it says so when ${what}, and one button puts it right`, async ({ page, cloud }) => {
      // No room left on the phone, for as long as the tab remembers that.
      await page.addInitScript(() => {
        const { put } = IDBObjectStore.prototype;
        IDBObjectStore.prototype.put = function (value: { id?: string }, key?: IDBValidKey) {
          if (sessionStorage.getItem('full') && value.id === 'cloud-pending') throw new DOMException('', 'QuotaExceededError');
          return put.call(this, value, key);
        };
      });
      cloud.refuses = status;
      await page.goto('/');
      if (!status) await page.evaluate(() => sessionStorage.setItem('full', 'yes'));
      await syncing(page);
      await is(page, name);
      await expect(state(page)).toContainText(says);
      await fitsWidth(page);
      // There's only room for the glyph up there, but it still has its name.
      await page.goto('/#/');
      const link = page.getByRole('link', { name: new RegExp(`^${short}.+Sync settings$`) });
      await expect(link).toBeInViewport({ ratio: 1 });
      await fitsWidth(page);
      await link.click();
      const again = button(page, 'Try again');
      await expect(again).toBeInViewport({ ratio: 1 });
      cloud.refuses = 0;
      await page.evaluate(() => sessionStorage.removeItem('full'));
      await again.press('Enter');
      await is(page, 'synced');
      await expect(button(page, 'Sync now')).toBeFocused();
      await expect(page.getByText(/^Last synced at /)).toBeVisible();
    });
  }
});
