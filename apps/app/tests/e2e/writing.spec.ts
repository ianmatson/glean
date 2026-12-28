import type { Page } from '@playwright/test';
import { activity, button, expect, newLesson, paste, test, tone } from './helpers';

/** A phone that takes its time to save. Whatever happens meanwhile must not be lost. */
const slowDisk = (page: Page) => page.addInitScript(() => {
  IDBTransaction.prototype.addEventListener = function (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) {
    const late = (event: Event) => void setTimeout(() => (listener as EventListener).call(this, event), 350);
    EventTarget.prototype.addEventListener.call(this, type, type === 'complete' && this.mode === 'readwrite' ? late : listener, options);
  };
});

test('letters typed while earlier ones are being saved all stay', async ({ page }) => {
  await slowDisk(page);
  await newLesson(page);
  await paste(page, 'Cup\nSpoon');
  await activity(page, 'Record').click();
  const field = page.getByLabel(/^What they say/);
  await field.click();
  for (const part of ['kiko', 'mbe ', 'chek', 'undu']) {
    await page.keyboard.type(part);
    await page.waitForTimeout(520); // long enough for a save to start, not to finish
  }
  await expect(field).toHaveValue('kikombe chekundu');
  // Taking it all out again counts too, even before the last save is done.
  await button(page, 'Next').click();
  await page.keyboard.press('e');
  await page.keyboard.type('kijiko');
  await page.waitForTimeout(450);
  await field.fill('');
  await button(page, 'Previous').click();
  await expect(field).toHaveValue('kikombe chekundu');
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(field).toHaveValue('kikombe chekundu');
  await button(page, 'Next').click();
  await expect(field).toHaveValue('');
});

test('undo in a transcript holds, even against a save that was already on its way', async ({ page }) => {
  await slowDisk(page);
  await newLesson(page, 'story');
  await page.getByLabel('Import').setInputFiles(tone(5));
  const line = (number: number) => page.getByRole('textbox', { name: new RegExp(`^Line ${number}\\b`) });
  await line(1).click();
  await page.keyboard.type('It began quietly');
  await page.waitForTimeout(1300); // saved
  await page.keyboard.press('Enter');
  await page.keyboard.type('Then the wind came');
  await page.waitForTimeout(850); // on its way
  await page.keyboard.press('ControlOrMeta+z');
  await expect(line(2)).toHaveValue('');
  await expect(line(2)).toBeFocused();
  await page.waitForTimeout(600);
  await expect(line(2)).toHaveValue('');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(line(2)).toHaveCount(0);
  await expect(button(page, 'Ask about “quietly”')).toBeVisible(); // back where the writing was
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(line(2)).toHaveValue('Then the wind came');
  await page.waitForTimeout(1200);
  await page.reload();
  await expect(line(2)).toHaveValue('Then the wind came');
});

test('a search with a space in it can be typed at any pace', async ({ page }) => {
  await page.goto('/#/sample');
  await expect(page.getByLabel('Lesson name')).toBeVisible();
  await page.goto('/#/library');
  await page.getByRole('searchbox').click();
  await page.keyboard.type('jeruk ');
  await page.waitForTimeout(300);
  await page.keyboard.type('nipis');
  await expect(page.getByRole('searchbox')).toHaveValue('jeruk nipis');
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveCount(1);
  await expect(button(page, 'Open Lime')).toBeVisible();
});
