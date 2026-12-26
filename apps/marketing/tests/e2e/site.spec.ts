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

test('the table starts with two pictures and grows to six', async ({ page }) => {
  await page.goto('/');
  const demo = page.getByRole('group', { name: 'Try the table' });
  await expect(demo.getByRole('img')).toHaveCount(2);
  for (let i = 0; i < 4; i++) await demo.getByRole('button', { name: 'Add a picture' }).click();
  await expect(demo.getByRole('img')).toHaveCount(6);
  await demo.getByRole('button', { name: 'Start over' }).click();
  await expect(demo.getByRole('img')).toHaveCount(2);
});

test('Open Glean goes to the matching local app, and to the live one without JavaScript', async ({ page, browser }) => {
  await page.goto('/');
  for (const link of await page.getByRole('link', { name: 'Open Glean' }).all()) await expect(link).toHaveAttribute('href', 'http://localhost:4173/');
  const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await plain.goto('/');
  await expect(plain.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(plain.getByRole('link', { name: 'Open Glean' }).first()).toHaveAttribute('href', 'https://app.glean.ianm.app/');
});

test('every link on the page leads somewhere', async ({ page, request }) => {
  await page.goto('/');
  for (const href of await page.locator('a').evaluateAll((links) => links.map((link) => link.getAttribute('href')!))) {
    if (href.startsWith('#')) await expect(page.locator(href)).toHaveCount(1);
    else if (href.startsWith('/')) expect((await request.get(href)).headers()['content-type']).toContain('text/plain');
    else expect(href).toBe('http://localhost:4173/');
  }
});
