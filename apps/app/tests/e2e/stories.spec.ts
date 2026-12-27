import type { Page } from '@playwright/test';
import { activity, button, expect, fakeMicrophone, firstRelease, fitsWidth, newLesson, position, restore, test, tone } from './helpers';

const line = (page: Page, number: number) => page.getByRole('textbox', { name: new RegExp(`^Line ${number}\\b`) });
/** Beside the transcript on a wide screen, behind a tab on a narrow one. */
async function turnTo(page: Page, name: 'Transcript' | 'To ask' | 'Words') {
  const tab = page.getByRole('radio', { name: new RegExp(`^${name}`) });
  if (await tab.isVisible()) await tab.check();
}

test('a story is recorded, written down and asked about, and its words lead back to it', async ({ page }) => {
  await fakeMicrophone(page);
  await newLesson(page, 'story');
  await page.getByLabel('Told by').fill('Asha');
  await button(page, 'Record').click();
  await expect(page.getByRole('timer')).toBeVisible();
  await page.waitForTimeout(1200);
  await button(page, 'Pause').click();
  await expect(page.getByText(/^Paused/)).toBeVisible();
  await button(page, 'Carry on').click();
  await expect(page.getByText(/^Listening/)).toBeVisible();
  await page.waitForTimeout(600);
  await button(page, 'Stop and keep').click();
  await expect(page.getByLabel('Name of this recording')).toHaveValue('First telling');
  await expect(page.getByText('Told by Asha.')).toBeVisible();

  await line(page, 1).click();
  await page.keyboard.type('They crossed the wide river');
  await page.keyboard.press('Enter');
  await page.keyboard.type('and slept');
  await expect(line(page, 2)).toHaveValue('and slept');
  // The caret is enough to say which word. A selection can be a whole phrase.
  await line(page, 1).click();
  await expect(page.getByRole('button', { name: /^Ask about “\w+”$/ })).toBeVisible();
  await line(page, 1).evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(17, 27));
  await button(page, 'Ask about “wide river”').click();
  // Taken back and marked again, as when it was the wrong word.
  await button(page, 'Unmark').click();
  await button(page, 'Ask about “wide river”').click();

  await turnTo(page, 'To ask');
  await page.getByLabel('What wide river means').fill('Where the ferry goes');
  await button(page, 'Keep as a word').click();
  await expect(page.getByText('“wide river” is one of your words now, bookmarked.')).toBeVisible();
  await turnTo(page, 'Words');
  await button(page, 'Open Where the ferry goes').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('They crossed the wide river')).toBeVisible();
  await sheet.getByRole('link', { name: /in the story$/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(line(page, 1)).toBeInViewport();
  await fitsWidth(page);

  await page.reload();
  await expect(line(page, 1)).toHaveValue('They crossed the wide river');
  await expect(line(page, 2)).toHaveValue('and slept');
  await page.goto('/#/library?show=bookmarked');
  await expect(button(page, 'Open Where the ferry goes')).toBeVisible();
  await page.getByRole('searchbox').fill('slept');
  await page.goto('/#/library?q=slept');
  await expect(page.getByRole('link', { name: /and slept/ })).toBeVisible();
});

test('a long recording keeps its place, and its lines keep their moments', async ({ page }) => {
  await newLesson(page, 'story');
  await page.getByLabel('Import').setInputFiles(tone(90, 'The ferry.wav'));
  await expect(page.getByLabel('Name of this recording')).toHaveValue('The ferry');
  await line(page, 1).click();
  await page.keyboard.type('It began quietly');
  await position(page).fill('40');
  await line(page, 1).press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Then the wind came');
  await expect(page.getByRole('textbox', { name: 'Line 2, 0:40' })).toHaveValue('Then the wind came');
  // Typing can be undone, line breaks and all, without losing the place.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(line(page, 2)).toHaveValue('');
  await expect(line(page, 2)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(line(page, 2)).toHaveCount(0);
  await expect(button(page, 'Ask about “quietly”')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(line(page, 2)).toHaveValue('Then the wind came');
  await button(page, 'Done writing').click();

  await button(page, 'Back to lessons').click();
  await page.getByRole('link', { name: 'A story', exact: true }).click();
  await expect(position(page)).toHaveAttribute('aria-valuetext', '0:40 of 1:30');
  await button(page, 'Play from the start').or(button(page, 'Play from 0:00')).click();
  await expect(button(page, 'Pause')).toBeVisible();
  await expect.poll(async () => Number(await position(page).inputValue())).toBeLessThan(20);
  await button(page, 'Play from 0:40').click();
  await expect.poll(async () => Number(await position(page).inputValue())).toBeGreaterThan(39.9);
  await button(page, 'Line 2 checked with the speaker').click();
  await expect(button(page, 'Line 2 checked with the speaker')).toHaveAttribute('aria-pressed', 'true');
  // Changing the words takes the check back.
  await line(page, 2).press('End');
  await page.keyboard.type('!');
  await expect(button(page, 'Line 2 checked with the speaker')).toHaveAttribute('aria-pressed', 'false');

  // Another recording has a place of its own.
  await button(page, 'Done writing').click();
  await button(page, 'Record').click();
  await page.getByLabel('Import').setInputFiles(tone(30, 'Told again.wav'));
  await expect(position(page)).toHaveAttribute('aria-valuetext', '0:00 of 0:30');
  await button(page, 'The ferry').click();
  await expect(line(page, 2)).toHaveValue('Then the wind came!');
});

test('a story from the first release opens with its old text beside its recording', async ({ page }) => {
  await restore(page, firstRelease());
  await expect(page.getByText(/^Restored\./)).toBeVisible();
  await page.goto('/#/');
  await page.getByRole('link', { name: /The trip home/ }).first().click();
  await expect(page.getByRole('heading', { name: '2 parts' })).toBeVisible();
  await button(page, 'Open On the train').click();
  await expect(line(page, 1)).toHaveValue('We left early.');
  await expect(line(page, 3)).toHaveValue('Then we slept.');
  await expect(page.getByLabel('Note')).toHaveValue('Which river?');
  await expect(position(page)).toHaveAttribute('aria-valuetext', '0:00 of 0:09');
  await button(page, 'Play').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await fitsWidth(page);
  await button(page, 'Undo').click();
  await expect(page.getByRole('heading', { name: '2 parts' })).toBeVisible();
  // It still practices like any other card.
  await activity(page, 'Review').click();
  await expect(page.getByLabel('What they say')).toHaveValue('We left early.\nThe river was high.\n\nThen we slept.');
});
