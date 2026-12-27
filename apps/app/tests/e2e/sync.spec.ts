import type { Page } from '@playwright/test';
import { Accounts, ANA, BEN, storeOf, type Cloud } from './accounts';
import { activity, button, expect, fakeMicrophone, fitsWidth, newLesson, paste, record, signIn, signOut, test as base, usedBefore } from './helpers';

const test = base.extend<{ cloud: Cloud }>({ cloud: ({ accounts }, use) => use(accounts.cloud) });

const state = (page: Page) => page.getByRole('status', { name: 'Sync', exact: true });
const is = (page: Page, now: string) => expect(state(page)).toHaveAttribute('data-state', now, { timeout: 12_000 });
const commits = (cloud: Cloud) => cloud.asked.filter((what) => what === 'commit').length;
/** Longer than an edit waits before it's sent. */
const aWhile = (page: Page) => page.waitForTimeout(3200);
const DEFAULT = 'New devices sync photos and recordings by default. You can pause sync in Settings.';
const ASK = 'Ask the speaker before saving their voice online.';

/** From a lesson with two words in it to the screen that says how it's syncing. */
async function syncing(page: Page) {
  await newLesson(page);
  await paste(page, 'Cup\nSpoon');
  await page.goto('/#/settings');
}
async function renameLanguage(page: Page, name: string) {
  await page.getByLabel(/^Name of /).fill(name);
  await page.keyboard.press('Tab');
}

test('a library from before sync was the default stays here until someone agrees, and the focus stays with the button', async ({ page, cloud }) => {
  await usedBefore(page, storeOf(ANA));
  await page.goto('/#/');
  await page.getByRole('link', { name: /^Sync off/ }).click();
  await is(page, 'off');
  await expect(button(page, 'Pause')).toHaveCount(0);
  const [ask, sheet] = [button(page, 'Turn on sync'), page.getByRole('dialog')];
  for (const no of [() => button(sheet, 'Not now').press('Enter'), () => page.keyboard.press('Escape')]) {
    await ask.press('Enter');
    await expect(sheet).toContainText('Glean will upload 2 lessons and 3 recordings');
    await no();
    await expect(page.locator('dialog')).toHaveCount(0); // gone, not just going
    await expect(ask).toBeFocused();
  }
  // Nor does what's changed after that, however long it's left.
  await renameLanguage(page, 'Another language');
  await aWhile(page);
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

test.describe('signing in for the first time', () => {
  test.use({ person: null });

  test('sync is explained first, then a new library syncs by itself', async ({ page, accounts, cloud }) => {
    await page.goto('/');
    await expect(page.getByText(DEFAULT)).toBeVisible();
    await page.getByLabel('Your email').fill(ANA.email);
    await button(page, 'Continue').click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await expect(page.getByText(DEFAULT)).toBeVisible();
    expect(cloud.asked).toEqual([]);
    await page.getByLabel('Six-digit code').fill(accounts.inbox.at(-1)!.code);
    await expect(page.getByRole('link', { name: 'Pause sync in Settings' })).toBeVisible();
    await syncing(page);
    await is(page, 'synced');
    await expect(button(page, 'Turn on sync')).toHaveCount(0);
    await expect(page.getByText('Sign in with the same email on each device. You can pause sync here.')).toBeVisible();
    expect(cloud.of(ANA).revision).toBeGreaterThan(0);
  });

  test('work from before accounts stays here when it’s added, even to a library that syncs', async ({ page, accounts, cloud }) => {
    accounts.cooldown = 0;
    await usedBefore(page);
    await page.goto('/');
    await signIn(page, accounts);
    await expect(page.getByText('This work won’t upload unless you add it and turn on sync.')).toBeVisible();
    await button(page, 'Leave for now').click();
    await expect(page.getByLabel('Which language are you learning?')).toBeVisible();
    await syncing(page);
    await is(page, 'synced');
    await expect(page.getByText('Adding it turns off sync on this device.')).toBeVisible();
    const { revision } = cloud.of(ANA);
    await button(page, 'Add to my account').click();
    await expect(page.getByText('Your earlier lessons are in your library now.')).toBeVisible();
    await page.goto('/#/settings');
    await is(page, 'off');
    const asked = cloud.asked.length;
    await renameLanguage(page, 'Another language');
    await aWhile(page);
    await page.reload();
    await is(page, 'off');
    expect(cloud.asked).toHaveLength(asked);
    expect(cloud.of(ANA).revision).toBe(revision);
    await button(page, 'Turn on sync').click();
    await button(page.getByRole('dialog'), 'Turn on sync').click();
    await is(page, 'synced');
    expect(cloud.of(ANA).revision).toBeGreaterThan(revision);
  });

  test('claiming that work straight away uploads none of it', async ({ page, accounts, cloud }) => {
    await usedBefore(page);
    await page.goto('/');
    await signIn(page, accounts);
    await button(page, 'Yes, add to my account').click();
    await expect(page.getByRole('link', { name: /^Sync off/ })).toBeVisible();
    await aWhile(page);
    expect(cloud.asked).toEqual([]);
  });

  test('a pause belongs to one account on this device, and outlasts signing out', async ({ page, accounts, cloud }) => {
    accounts.cooldown = 0;
    await page.goto('/');
    await signIn(page, accounts);
    await syncing(page);
    await is(page, 'synced');
    await button(page, 'Pause').click();
    await is(page, 'paused');
    const { revision } = cloud.of(ANA);
    await renameLanguage(page, 'Only here');
    await aWhile(page);
    await page.reload();
    await is(page, 'paused');
    await signOut(page);

    // Someone else starts with sync on, and with nothing of Ana's.
    await signIn(page, accounts, BEN);
    await page.goto('/#/settings');
    await is(page, 'synced');
    await expect(state(page)).toContainText('No lessons to download.');
    expect(cloud.of(BEN).revision).toBe(0);
    await signOut(page);

    await signIn(page, accounts);
    await page.goto('/#/settings');
    await is(page, 'paused');
    expect(cloud.of(ANA).revision).toBe(revision);
    await button(page, 'Resume sync').click();
    await is(page, 'synced');
    expect(cloud.of(ANA).revision).toBeGreaterThan(revision);
  });
});

test('a new device can be paused before anything is made on it, even before it has synced', async ({ page, cloud }) => {
  await page.route('**/api/sync/head', () => {}); // no answer yet
  await page.goto('/');
  await expect(page.getByText('Syncing your library…')).toBeVisible();
  await page.getByRole('link', { name: 'Pause sync in Settings' }).click();
  await button(page, 'Pause').click();
  await is(page, 'off'); // nothing ever synced here, so there's nothing to resume
  await expect(button(page, 'Turn on sync')).toBeFocused();
  await page.unroute('**/api/sync/head');
  await syncing(page);
  await aWhile(page);
  await page.reload();
  await is(page, 'off');
  expect(cloud.asked).toEqual([]);
});

test('a second device has the lessons without being asked', async ({ page, browser, cloud }) => {
  await syncing(page);
  await is(page, 'synced');
  const { revision } = cloud.of(ANA);
  const context = await browser.newContext();
  try {
    await Accounts.in(context, ANA, cloud);
    const other = await context.newPage();
    await other.goto('/');
    await expect(other.getByRole('link', { name: 'First words', exact: true })).toBeVisible({ timeout: 12_000 });
    await other.goto('/#/settings');
    await is(other, 'synced');
    expect(cloud.of(ANA).revision).toBe(revision); // it had nothing to add
  } finally {
    await context.close();
  }
});

test('whoever records is reminded to ask, for as long as recordings go online', async ({ page }) => {
  await fakeMicrophone(page);
  await newLesson(page);
  await paste(page, 'Cup\nSpoon');
  await activity(page, 'Record').click();
  await expect(page.getByText(ASK)).toBeVisible();
  await page.goto('/#/settings');
  await is(page, 'synced');
  await button(page, 'Pause').click();
  await page.goBack();
  await expect(button(page, 'Record')).toBeVisible();
  await expect(page.getByText(ASK)).toHaveCount(0);
  await page.goto('/#/settings');
  await button(page, 'Resume sync').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await page.goBack();
  await expect(page.getByText(ASK)).toBeVisible();
  // Once there's a recording, the question has been asked.
  await record(page);
  await expect(page.getByText(ASK)).toHaveCount(0);
});

test('a story asks for permission to record, and to keep it online', async ({ page }) => {
  await newLesson(page, 'story');
  const story = page.url();
  await expect(page.getByText('Ask the speaker before you record or save their voice online.')).toBeInViewport({ ratio: 1 });
  await page.goto('/#/settings');
  await button(page, 'Pause').click();
  await page.goto(story);
  await expect(page.getByText('Ask the speaker’s permission before you record.')).toBeVisible();
});

test('it never says it’s up to date while something is still on its way', async ({ page, cloud }) => {
  await syncing(page);
  await is(page, 'synced');
  const before = commits(cloud);
  const said = await state(page).evaluateHandle((node: HTMLElement) => {
    const all: string[] = [];
    new MutationObserver(() => all.push(node.dataset.state!)).observe(node, { attributeFilter: ['data-state'] });
    return all;
  });
  let release = () => {};
  cloud.until = new Promise((done) => (release = done));
  await renameLanguage(page, 'Second name');
  await expect.poll(() => commits(cloud), { timeout: 8000 }).toBe(before + 1);
  // Something else changes while that's being sent.
  await renameLanguage(page, 'Third name');
  await page.waitForTimeout(400);
  cloud.until = undefined;
  release();
  await expect.poll(() => commits(cloud), { timeout: 8000 }).toBe(before + 2);
  await is(page, 'synced');
  const all = await said.jsonValue();
  expect(all.at(-1)).toBe('synced');
  expect(all.slice(0, -1)).not.toContain('synced');
});

test('a device with nothing on it says where lessons from another one are', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('No synced lessons yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Pause sync in Settings' }).click();
  await is(page, 'synced');
  await expect(state(page)).toContainText('No lessons to download. Check that sync is on where you created them.');
  await button(page, 'Pause').click();
  await is(page, 'paused');
  await page.goto('/#/');
  await expect(page.getByRole('link', { name: 'Sync settings' })).toBeVisible();
});

test('a session that ended while syncing picks up again after signing in', async ({ page, accounts }) => {
  accounts.cooldown = 0;
  await syncing(page);
  await is(page, 'synced');
  accounts.person = null;
  await button(page, 'Sync now').click();
  await expect(page.getByRole('heading', { name: 'Sign in again' })).toBeVisible();
  await signIn(page, accounts);
  await is(page, 'synced');
});

test.describe('on a small phone', () => {
  test.beforeEach(async ({ page }, { project }) => {
    test.skip(project.name !== 'phone', 'Only a phone is ever this small.');
    await page.setViewportSize({ width: 320, height: 454 });
  });

  test('there’s room to read what sync does, and both answers stay in reach', async ({ page }) => {
    await usedBefore(page, storeOf(ANA));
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
