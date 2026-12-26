import { expect, test } from '@playwright/test';
import { fakeMicrophone, fitsWidth, newLesson, picture, step, table } from './helpers';

test.beforeEach(async ({ page }) => {
  page.on('pageerror', (error) => { throw error; });
});

test('the sample starts with two pictures and grows, and the table is remembered', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Six animals/ }).click();
  await expect(table(page)).toHaveCount(2);
  await page.getByRole('button', { name: /Add the next one/ }).click();
  await expect(table(page)).toHaveCount(3);
  await fitsWidth(page);
  await page.reload();
  await expect(table(page)).toHaveCount(3);
  await table(page).nth(2).click();
  await page.getByRole('button', { name: 'Play sample' }).click();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play sample' })).toBeVisible();
  await page.getByRole('button', { name: 'Take off' }).click();
  await expect(table(page)).toHaveCount(2);
});

test('the front page plays a word from the last lesson, one after another', async ({ page }) => {
  await page.goto('/');
  const quick = page.getByRole('region', { name: 'Quick listen' });
  await expect(quick.getByRole('img', { name: 'Cat' })).toBeVisible();
  await quick.getByRole('button', { name: 'Play the first one' }).click();
  await expect(quick.getByRole('button', { name: 'Stop' })).toBeVisible();
  await quick.getByRole('button', { name: 'Play the next one' }).click();
  await expect(quick.getByRole('img', { name: 'Dog' })).toBeVisible();
  await expect(quick.getByText('2 of 6 in Six animals')).toBeVisible();
  await fitsWidth(page);
});

test('the hand follows the voice round the dial, and stays away for reduced motion', async ({ page }) => {
  // Every position the hand takes, however short the word is.
  await page.addInitScript(() => {
    const seen = ((window as unknown as { hand: number[] }).hand = []) as number[];
    new MutationObserver(() => {
      const turned = document.querySelector('.hand')?.getAttribute('transform')?.match(/rotate\(([\d.]+)/)?.[1];
      if (turned) seen.push(Number(turned));
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['transform'] });
  });
  await page.goto('/#/lesson/sample-animals/review');
  await page.getByRole('button', { name: 'Play Goat' }).click();
  await expect(page.locator('.hand')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Goat' })).toBeVisible();
  const angles = await page.evaluate(() => (window as unknown as { hand: number[] }).hand);
  expect(Math.max(...angles)).toBeGreaterThan(180);
  expect(angles).toEqual(angles.toSorted((a, b) => a - b));

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Play Goat' }).click();
  await expect(page.getByRole('button', { name: 'Stop Goat' })).toBeVisible();
  await expect(page.locator('.hand')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Play Goat' })).toBeVisible();
});

test('checking with a helper needs no recording and counts a miss against the right item', async ({ page }) => {
  await page.goto('/#/lesson/sample-animals/interact');
  await step(page, 1).click();
  await expect(page.getByText('Nothing is being recorded.')).toBeVisible();
  await page.getByRole('button', { name: 'Dog' }).click();
  await page.getByRole('button', { name: 'Yes' }).click();
  await expect(page.getByText('1 right, 0 missed')).toBeVisible();
  await page.getByRole('button', { name: 'Dog' }).click();
  await page.getByRole('button', { name: 'No, another one' }).click();
  await page.getByRole('button', { name: 'Cat' }).click();
  await expect(page.getByText('1 right, 1 missed')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Cat' })).toBeVisible();
  await page.getByRole('button', { name: 'Difficult' }).click();
  await page.getByRole('link', { name: 'Review' }).click();
  await expect(page.getByRole('button', { name: 'Difficult (1)' })).toBeVisible();
});

test('review asks every item once, scores first tries and offers the misses again', async ({ page }) => {
  await page.goto('/#/lesson/sample-animals/review');
  await page.getByRole('button', { name: 'Start listening' }).click();
  for (let i = 0; i < 6; i++) {
    await expect(page.getByText(`${i + 1} of 6`, { exact: true })).toBeVisible();
    await expect(table(page)).toHaveCount(4);
    // Pictures must not name themselves here.
    if (i === 0) await expect(page.getByRole('button', { name: /Cat|Dog|Bird|Chicken|Cow|Goat/ })).toHaveCount(0);
    const next = page.getByRole('button', { name: /^(Next|Finish)$/ });
    for (let choice = 0; choice < 4 && !(await next.isVisible()); choice++) await table(page).nth(choice).click();
    await next.click();
  }
  await expect(page.getByRole('heading', { name: /on the first try/ })).toBeVisible();
  await fitsWidth(page);
});

test('an own lesson keeps pictures, recordings and imports, and moves to another device', async ({ page, browser }, info) => {
  await fakeMicrophone(page);
  await newLesson(page);
  await page.getByLabel('Add pictures').setInputFiles([await picture(page, 'a.jpg', '#c33'), await picture(page, 'b.jpg', '#33c')]);
  await expect(page.getByLabel(/Reminder for item/)).toHaveCount(2);
  await page.getByLabel('Reminder for item 1').fill('Red cup');
  await page.getByLabel('Reminder for item 1').blur();
  await page.getByRole('button', { name: 'Add an expression' }).click();
  await page.getByLabel('Your reminder').fill('Saying goodbye');
  await page.getByRole('button', { name: 'Add it' }).click();
  await expect(page.getByLabel(/Reminder for item/)).toHaveCount(3);

  // Pictures are made smaller on the way in.
  const size = await page.getByRole('img', { name: 'Red cup' }).evaluate((image: HTMLImageElement) => [image.naturalWidth, image.naturalHeight]);
  expect(size).toEqual([1600, 800]);

  await page.getByRole('link', { name: 'Interact' }).click();
  await expect(table(page)).toHaveCount(2);
  await step(page, 2).click();
  await page.getByRole('button', { name: 'Record', exact: true }).and(page.locator('.record')).click();
  await expect(page.getByRole('timer')).toBeVisible();
  const before = await page.locator('.record .marks').getAttribute('d');
  await page.waitForTimeout(900);
  // The dial draws what the microphone hears.
  expect(await page.locator('.record .marks').getAttribute('d')).not.toBe(before);
  await page.getByRole('button', { name: 'Stop and keep' }).click();
  await expect(page.getByText('1 of 3 recorded.')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();

  // Leaving mid-recording keeps the take.
  await page.locator('.record').click();
  await expect(page.getByRole('timer')).toBeVisible();
  await page.waitForTimeout(900);
  await page.getByRole('link', { name: 'Prepare' }).click();
  await expect(page.getByText('Has sound')).toHaveCount(2);

  await page.getByRole('button', { name: 'Edit Saying goodbye' }).click();
  await page.getByLabel('Import a sound').setInputFiles('public/animals/cat.wav');
  await expect(page.getByText('Imported sound')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Has sound')).toHaveCount(3);

  await page.reload();
  await expect(page.getByText('Has sound')).toHaveCount(3);
  await expect(page.getByRole('img', { name: 'Red cup' })).toBeVisible();
  await page.getByRole('link', { name: 'Review' }).click();
  // Its ring is measured from the recording itself, on this device.
  await expect.poll(() => page.getByRole('button', { name: 'Play Red cup' }).locator('.marks').evaluate((marks: SVGPathElement) => marks.getBBox().width)).toBeGreaterThan(80);
  await page.getByRole('button', { name: 'Play Red cup' }).click();
  await expect(page.getByRole('button', { name: 'Stop Red cup' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play Red cup' })).toBeVisible();

  await page.goto('/#/backup');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save a backup file' }).click();
  const file = info.outputPath('library.glean');
  await (await download).saveAs(file);

  const other = await (await browser.newContext()).newPage();
  await other.goto('/#/backup');
  await other.locator('input[type=file]').setInputFiles(file);
  await expect(other.getByRole('status')).toContainText('Restored. 3 added');
  await other.goto('/#/');
  await other.getByRole('link', { name: /Kitchen/ }).click();
  await other.getByRole('link', { name: 'Review' }).click();
  await other.getByRole('button', { name: 'Play Red cup' }).click();
  await expect(other.getByRole('button', { name: 'Stop Red cup' })).toBeVisible();
  await expect(other.getByRole('button', { name: 'Play Red cup' })).toBeVisible();
  await other.context().close();
});

test('routines stay in order', async ({ page }) => {
  await newLesson(page, 'Routines');
  await page.getByLabel('Add pictures').setInputFiles([await picture(page, 'a.jpg', '#c33', 300), await picture(page, 'b.jpg', '#33c', 300)]);
  await page.getByLabel('Reminder for item 1').fill('First');
  await page.getByLabel('Reminder for item 2').fill('Second');
  await page.getByLabel('Reminder for item 2').blur();
  await page.getByRole('button', { name: 'Edit Second' }).click();
  await page.getByRole('button', { name: 'Move earlier' }).click();
  await expect(page.getByText('1 of 2')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Interact' }).click();
  await expect(table(page).first()).toHaveAccessibleName(/Second/);
  await expect(page.getByRole('button', { name: 'Play in order' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Mix up' })).toHaveCount(0);
});

test('a blocked microphone is explained and import still works', async ({ page }) => {
  await page.addInitScript(() => {
    MediaDevices.prototype.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await page.goto('/#/lesson/sample-animals/interact');
  await step(page, 2).click();
  await page.locator('.record').click();
  await expect(page.getByRole('alert')).toContainText('microphone is turned off');
  await page.getByLabel('Import a sound').setInputFiles('public/animals/dog.wav');
  await expect(page.getByText('1 of 6 recorded.')).toBeVisible();
});

test('a damaged backup is refused with an explanation', async ({ page }) => {
  await page.goto('/#/backup');
  await page.locator('input[type=file]').setInputFiles({ name: 'x.glean', mimeType: 'application/zip', buffer: Buffer.from('not a zip') });
  await expect(page.getByText('That isn’t a Glean backup, or it is damaged.')).toBeVisible();
});
