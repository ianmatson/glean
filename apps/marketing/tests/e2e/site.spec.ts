import { expect, test } from '@playwright/test';

for (const width of [360, 768, 1024, 1440]) {
  test(`fits and loads everything from its own address at ${width}px`, async ({ page }) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => { if (message.type() !== 'log' && message.type() !== 'info') problems.push(message.text()); });
    page.on('response', (response) => { if (!response.ok() || !response.url().startsWith('http://localhost:4174/')) problems.push(response.url()); });
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    for (const image of await page.locator('img').all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(problems).toEqual([]);
  });
}

test('the lesson starts with two pictures and grows to six', async ({ page }) => {
  await page.goto('/');
  const demo = page.getByRole('group', { name: 'Try a lesson' });
  const pictures = demo.locator('.picture');
  await expect(pictures).toHaveCount(2);
  for (let i = 0; i < 4; i++) await demo.getByRole('button', { name: 'Add a picture' }).click();
  await expect(pictures).toHaveCount(6);
  await demo.getByRole('button', { name: 'Start over' }).click();
  await expect(pictures).toHaveCount(2);
});

test('voices load and play only when pressed, one at a time', async ({ page }) => {
  const sounds: string[] = [];
  page.on('request', (request) => { if (request.url().endsWith('.wav')) sounds.push(new URL(request.url()).pathname); });
  await page.goto('/');
  await page.getByRole('heading', { name: 'Every word has a shape' }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  expect(sounds).toEqual([]);

  const demo = page.getByRole('group', { name: 'Try a lesson' });
  await demo.getByRole('button', { name: 'Dog' }).click();
  await expect(demo.getByRole('button', { name: 'Stop anjing' })).toBeVisible();
  await expect(demo.locator('.hand')).toBeVisible();
  await expect(demo.getByRole('button', { name: 'Play anjing' })).toBeVisible(); // it reached the end
  expect(sounds).toEqual(['/demo/dog.wav']);

  const shapes = page.locator('.voices');
  await shapes.getByRole('button', { name: 'Play kambing' }).click();
  await expect(shapes.getByRole('button', { name: 'Stop kambing' })).toBeVisible();
  await shapes.getByRole('button', { name: 'Play sapi' }).click();
  await expect(shapes.getByRole('button', { name: 'Stop sapi' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Stop/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Stop/ })).toHaveCount(0);
});

test('a sound that can’t load says so and can be tried again', async ({ page }) => {
  await page.route('**/demo/cat.wav', (route) => route.abort());
  await page.goto('/');
  const demo = page.getByRole('group', { name: 'Try a lesson' });
  await demo.getByRole('button', { name: 'Play kucing' }).click();
  await expect(demo.getByText('That sound didn’t load.')).toBeVisible();
  await page.unroute('**/demo/cat.wav');
  await demo.getByRole('button', { name: 'Play kucing' }).click();
  await expect(demo.getByRole('button', { name: 'Stop kucing' })).toBeVisible();
});

test('reduced motion keeps the sound and drops the moving hand', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const demo = page.getByRole('group', { name: 'Try a lesson' });
  await demo.getByRole('button', { name: 'Play kucing' }).click();
  await expect(demo.getByRole('button', { name: 'Stop kucing' })).toBeVisible();
  await expect(demo.locator('.hand')).toBeHidden();
  await expect(demo.getByRole('button', { name: 'Play kucing' })).toBeVisible();
});

test('Open Glean goes to the matching local app, and to the live one without JavaScript', async ({ page, browser }) => {
  await page.goto('/');
  for (const link of await page.getByRole('link', { name: 'Open Glean' }).all()) await expect(link).toHaveAttribute('href', 'http://localhost:4173/');
  const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await plain.goto('/');
  await expect(plain.getByRole('heading', { level: 1 })).toBeVisible();
  for (const link of await plain.getByRole('link', { name: 'Open Glean' }).all()) await expect(link).toHaveAttribute('href', 'https://app.glean.ianm.app/');
  // The picture of the voice is part of the page, not drawn by a script.
  await expect(plain.locator('.instrument .marks')).toHaveAttribute('d', /^M/);
  for (const heading of ['Prepare', 'Interact', 'Record', 'Review', 'Your recordings stay with you']) await expect(plain.getByRole('heading', { name: heading, exact: false }).first()).toBeVisible();
});

test('every link on the page leads somewhere', async ({ page, request }) => {
  await page.goto('/');
  for (const href of await page.locator('a').evaluateAll((links) => links.map((link) => link.getAttribute('href')!))) {
    if (href.startsWith('#')) await expect(page.locator(href)).toHaveCount(1);
    else if (href.startsWith('/')) expect((await request.get(href)).headers()['content-type']).toContain('text/plain');
    else expect(href).toBe('http://localhost:4173/');
  }
});
