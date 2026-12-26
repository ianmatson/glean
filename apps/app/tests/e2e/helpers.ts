import { expect, type Page } from '@playwright/test';

/** A generated tone in place of a microphone. Recording, storage and playback stay real. */
export async function fakeMicrophone(page: Page) {
  await page.addInitScript(() => {
    MediaDevices.prototype.getUserMedia = async () => {
      const context = new AudioContext();
      const tone = context.createOscillator();
      const output = context.createMediaStreamDestination();
      tone.connect(output);
      tone.start();
      return output.stream;
    };
  });
}

/** Real JPEG bytes, drawn in the page. */
export async function picture(page: Page, name: string, colour: string, width = 2400) {
  const base64 = await page.evaluate(([fill, w]) => {
    const canvas = document.createElement('canvas');
    canvas.width = Number(w);
    canvas.height = 1200;
    const context = canvas.getContext('2d')!;
    context.fillStyle = String(fill);
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg').split(',')[1]!;
  }, [colour, width]);
  return { name, mimeType: 'image/jpeg', buffer: Buffer.from(base64, 'base64') };
}

export async function newLesson(page: Page, level = 'Words') {
  await page.goto('/#/new');
  await page.getByLabel('Language').fill('Test language');
  await page.getByLabel('Lesson name').fill('Kitchen');
  await page.getByRole('radio', { name: level }).check();
  await page.getByRole('button', { name: 'Start preparing' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a few pictures' })).toBeVisible();
}

export async function fitsWidth(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

export const step = (page: Page, index: 0 | 1 | 2) => page.getByRole('group', { name: 'With your helper' }).getByRole('button').nth(index);
export const table = (page: Page) => page.locator('.print');
