// Retakes the screenshots on the site from the real app.
// Run `npm run build -w @glean/app` and `npm run preview -w @glean/app` first,
// then `node scripts/capture.js` here. Uses the installed Chrome.
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const app = 'http://localhost:4173';
const screens = new URL('../public/screens/', import.meta.url).pathname;
mkdirSync(screens, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });

/** Speaks the credited sample words into the app's microphone, so the record dial draws a real voice. */
function speakSamples() {
  MediaDevices.prototype.getUserMedia = async () => {
    const context = new AudioContext();
    const output = context.createMediaStreamDestination();
    let at = context.currentTime + 0.2;
    for (const name of ['bird', 'goat', 'cat', 'chicken', 'dog', 'cow', 'bird', 'cat']) {
      const source = context.createBufferSource();
      source.buffer = await context.decodeAudioData(await (await fetch(`/animals/${name}.wav`)).arrayBuffer());
      source.connect(output);
      source.start(at);
      at += source.buffer.duration;
    }
    return output.stream;
  };
}

async function capture(size, viewport, deviceScaleFactor) {
  const context = await browser.newContext({ viewport, deviceScaleFactor, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.addInitScript(speakSamples);
  const shoot = async (name) => {
    await page.mouse.move(0, 0);
    await page.waitForFunction(() => [...document.images].every((image) => image.complete));
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${screens}${name}-${size}.jpg`, type: 'jpeg', quality: 84 });
  };
  await page.goto(`${app}/#/lesson/sample-animals/prepare`);
  await page.getByRole('button', { name: 'Edit Cat' }).waitFor();
  await shoot('prepare');
  await page.goto(`${app}/#/lesson/sample-animals/interact`);
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: /Add the next one/ }).click();
  await page.locator('.print').nth(size === 'phone' ? 0 : 1).click();
  await shoot('interact');
  await page.getByRole('group', { name: 'With your helper' }).getByRole('button', { name: /Record/ }).click();
  await page.locator('.record').click();
  await page.getByRole('timer').filter({ hasText: '0:07' }).waitFor({ timeout: 12_000 });
  await shoot('record');
  await page.getByRole('button', { name: 'Stop and keep' }).click();
  await page.getByText('1 of 6 recorded.').waitFor();
  // Its own recording goes again, so Review shows the bundled ones.
  await page.getByRole('button', { name: 'Delete recording' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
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

await Promise.all([capture('tablet', { width: 1024, height: 768 }, 1.5), capture('phone', { width: 390, height: 780 }, 2)]);
await browser.close();
