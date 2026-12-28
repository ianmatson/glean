import type { Page } from '@playwright/test';
import { ANA, storeOf } from './accounts';
import { activity, button, expect, fakeMicrophone, newLesson, record, signIn, signOut, test, tiles } from './helpers';

/** Everything Glean needs is on the device. That's a download, so a busy computer gets longer than usual. */
const saved = (page: Page) => expect(page.getByText('Ready to use offline')).toBeVisible({ timeout: 15_000 });

/** The lessons this device would pick up again, by language. */
const lastOpened = (page: Page) => page.evaluate(async (name) => {
  const finished = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const db = await finished(indexedDB.open(name));
  const row = await finished<{ value: string } | undefined>(db.transaction('meta').objectStore('meta').get('preferences'));
  db.close();
  return row ? Object.values((JSON.parse(row.value) as { opened: Record<string, string> }).opened) : [];
}, storeOf(ANA));

test('one visit is enough to work without a connection', async ({ page, context }) => {
  const outside: string[] = [];
  page.on('request', (request) => { if (!/^(http:\/\/localhost:4173|blob:|data:)/.test(request.url())) outside.push(request.url()); });
  await page.goto('/#/settings');
  await saved(page);
  await context.setOffline(true);
  await page.goto('/#/lesson/sample-animals/review');
  await page.reload();
  await expect(page.getByLabel('Which language are you learning?')).toBeVisible();
  await page.goto('/#/sample');
  await button(page, 'Play Bread').click(); // never fetched before going offline
  await expect(button(page, 'Stop Bread')).toBeVisible();
  await expect(button(page, 'Play Bread')).toBeVisible();
  await activity(page, 'Table').click();
  await expect(tiles(page)).toHaveCount(2);
  await expect.poll(() => tiles(page).locator('img').evaluateAll((images) => images.length > 1 && images.every((image) => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await button(page, 'Close').click();

  const credits = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Sample credits' }).click();
  await expect((await credits).getByText('Lingua Libre').first()).toBeVisible();
  for (const [path, words] of [['/animals/credits.txt', 'Lingua Libre'], ['/licenses.txt', 'Third-party licenses']] as const) {
    const file = await context.newPage();
    await file.goto(path);
    await expect(file.getByText(words).first()).toBeVisible();
  }
  expect(outside).toEqual([]);
});

test('how to connect an app can be read without a connection', async ({ page, context }) => {
  await page.goto('/#/settings');
  await saved(page);
  await context.setOffline(true);
  await page.goto('/#/connections?app=chatgpt');
  await page.reload();
  await expect(page.locator('details[open] ol > li').first()).toBeVisible();
  await expect(button(page, 'Copy address')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText(['Go online to load your drafts.', 'Go online to load your apps.']);
});

test('a lesson made without a connection is there the next time, with or without one', async ({ page, context }) => {
  await fakeMicrophone(page);
  await page.goto('/#/settings');
  await saved(page);
  await context.setOffline(true);
  await newLesson(page);
  await button(page, 'Add an expression').click();
  await page.getByLabel('Your reminder').fill('When someone leaves');
  await page.getByLabel('Your reminder').press('Enter');
  await expect(page.getByText('1 added.')).toBeVisible();
  await button(page.getByRole('dialog'), 'Close').click();
  await activity(page, 'Record').click();
  await record(page);
  await page.reload();
  await expect(page.getByText('Take 1')).toBeVisible();
  await context.setOffline(false);
  await page.goto('/');
  await button(page, 'Hear it').click();
  await expect(button(page, 'Stop')).toBeVisible();
});

test('the worker leaves /api to the server, page loads included', async ({ page, context }) => {
  await page.goto('/#/settings');
  await saved(page);
  await page.reload();
  await context.setOffline(true);
  expect(await page.evaluate(() => fetch('/api/health').then(() => 'answered', () => 'network'))).toBe('network');
  // A tab each: a failed page load would interrupt the next one.
  for (const path of ['/api', '/api/anything']) {
    await expect((await context.newPage()).goto(path)).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
  }
  await page.goto('/apiary'); // not the API, so the app answers
  await expect(page.getByLabel('Which language are you learning?')).toBeVisible();
});

test.describe('signing in', () => {
  test.use({ person: null });

  test('takes a connection once, and none after that', async ({ page, context, accounts }) => {
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await context.setOffline(true);
    await page.goto('/#/sample');
    await page.reload();
    await expect(page.getByText('You’re offline. Connect to sign in.')).toBeVisible();
    await page.getByLabel('Your email').fill(ANA.email);
    await button(page, 'Continue').click();
    await expect(page.getByRole('alert')).toHaveText('Can’t reach Glean. Check your connection and try again.');
    await expect(page.getByRole('heading', { name: 'On the table' })).toHaveCount(0);

    await context.setOffline(false);
    await signIn(page, accounts);
    await expect(page.getByLabel('Lesson name')).toHaveValue('On the table');
    // The lesson to come back to is written down a moment after it opens. Closing before that would bring up another.
    await expect.poll(() => lastOpened(page)).toContain('sample-table');
    await context.setOffline(true);
    await page.close();
    const later = await context.newPage();
    await later.goto('/');
    await expect(later.getByRole('link', { name: 'On the table', exact: true })).toBeVisible();
    await later.goto('/#/settings');
    await expect(later.getByText('You’re signed in')).toBeVisible();

    // Nor does it matter if the server is in trouble. Only a clear no from it counts.
    accounts.down = true;
    await context.setOffline(false);
    await later.reload();
    await expect.poll(() => accounts.asked.at(-1)).toBe('session');
    await expect(later.getByText('You’re signed in')).toBeVisible();
    accounts.down = false;
    await later.reload();
    await expect(later.getByText(ANA.email)).toBeVisible();
  });

  test('out works at once without a connection, and the server hears of it first', async ({ page, context, accounts }) => {
    accounts.cooldown = 0;
    await page.goto('/');
    await signIn(page, accounts);
    await newLesson(page);
    await page.goto('/#/settings');
    await saved(page);
    await context.setOffline(true);
    await signOut(page);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await page.goto('/#/library');
    await expect(page.getByText('You’re offline. Connect to sign in.')).toBeVisible();
    await expect(page.getByText('First words')).toHaveCount(0);

    // The cookie is still good at this point. It isn't used to get back in.
    expect(accounts.person).toEqual(ANA);
    const before = accounts.asked.length;
    await context.setOffline(false);
    await expect.poll(() => accounts.asked.slice(before)).toEqual([`logout ${ANA.id}`, 'session']);
    expect(accounts.person).toBeNull();
    await expect(page.getByLabel('Your email')).toBeVisible();
    await signIn(page, accounts);
    await page.goto('/#/');
    await expect(page.getByRole('link', { name: 'First words', exact: true })).toBeVisible();
  });
});
