// Retakes the screenshots on the site from the real app.
// Run `npm run build -w @glean/app` and `npm run preview -w @glean/app` first,
// then `node scripts/capture.js` here. Uses the installed Chrome.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const app = 'http://localhost:4173';
const screens = new URL('../public/screens/', import.meta.url).pathname;
mkdirSync(screens, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });

async function capture(size, viewport, deviceScaleFactor) {
  const context = await browser.newContext({ viewport, deviceScaleFactor, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const shoot = async (name) => {
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => [...document.images].every((image) => image.complete));
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${screens}${name}-${size}.jpg`, type: 'jpeg', quality: 80 });
  };
  await page.goto(`${app}/#/lesson/sample-animals/prepare`);
  await page.getByRole('button', { name: 'Edit Cat' }).waitFor();
  await shoot('prepare');
  await page.goto(`${app}/#/lesson/sample-animals/interact`);
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: /Add the next one/ }).click();
  await page.locator('.print').nth(size === 'phone' ? 0 : 1).click();
  await shoot('interact');
  await page.goto(`${app}/#/lesson/sample-animals/review`);
  const next = page.getByRole('button', { name: 'Next' });
  // The choices are shuffled, so start again until the first tap is right.
  do {
    await page.reload();
    await page.getByRole('button', { name: 'Start listening' }).click();
    await page.locator('.print').first().click();
  } while (!(await next.isVisible()));
  await shoot('review');
  await context.close();
}

async function share() {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' });
  await page.goto(`${app}/#/lesson/sample-animals/interact`);
  await page.getByRole('button', { name: /Add the next one/ }).click();
  await page.getByRole('button', { name: 'Only pictures' }).click();
  await page.addStyleTag({ content: '.exit{display:none!important}.pictures{padding-top:0!important}' });
  await page.waitForTimeout(400);
  await page.screenshot({ path: new URL('../public/share.jpg', import.meta.url).pathname, type: 'jpeg', quality: 82 });
}

await Promise.all([capture('tablet', { width: 1024, height: 768 }, 1.5), capture('phone', { width: 390, height: 780 }, 2), share()]);
await browser.close();
