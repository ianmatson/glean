import { expect, test } from '@playwright/test';
import { table } from './helpers';

test('one visit is enough to work without a connection', async ({ page, context }) => {
  const outside: string[] = [];
  page.on('request', (request) => { if (!/^(http:\/\/localhost:4173|blob:|data:)/.test(request.url())) outside.push(request.url()); });
  await page.goto('/');
  await expect(page.getByText('opens without a connection')).toBeVisible();
  await context.setOffline(true);
  await page.goto('/#/lesson/sample-animals/review');
  await page.reload();
  await page.getByRole('button', { name: 'Play Goat' }).click(); // never fetched before going offline
  await expect(page.getByRole('button', { name: 'Stop Goat' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Goat' })).toBeVisible();
  await page.getByRole('link', { name: 'Interact' }).click();
  await expect(table(page)).toHaveCount(2);
  await expect.poll(() => table(page).locator('img').evaluateAll((images) => images.every((image) => (image as HTMLImageElement).naturalWidth > 0))).toBe(true);

  const credits = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Credits' }).click();
  await expect((await credits).getByText('Lingua Libre')).toBeVisible();
  const licenses = await context.newPage();
  await licenses.goto('/licenses.txt');
  await expect(licenses.getByText('Third-party licenses')).toBeVisible();
  expect(outside).toEqual([]);
});

test('the worker leaves /api to the server, page loads included', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByText('opens without a connection')).toBeVisible();
  await page.reload();
  await context.setOffline(true);
  expect(await page.evaluate(() => fetch('/api/health').then(() => 'answered', () => 'network'))).toBe('network');
  // A tab each: a failed page load would interrupt the next one.
  for (const path of ['/api', '/api/anything']) {
    await expect((await context.newPage()).goto(path)).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
  }
  await page.goto('/apiary'); // not the API, so the app answers
  await expect(page.getByRole('heading', { name: 'Your lessons' })).toBeVisible();
});
