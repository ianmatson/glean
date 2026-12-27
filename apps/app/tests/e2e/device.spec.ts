import { Accounts, ANA, storeOf } from './accounts';
import { activity, button, cutOff, expect, fakeMicrophone, firstRelease, newLesson, paste, picture, position, record, recordingSeconds, restore, test, tiles } from './helpers';

test('a library moves to another device with its recordings, and only once', async ({ page, browser }, info) => {
  await fakeMicrophone(page);
  await newLesson(page);
  await page.getByLabel('Add pictures').setInputFiles(await picture(page, 'red cup.jpg', '#c33', 300));
  await expect(button(page, 'Open Red cup')).toBeVisible();
  await activity(page, 'Record').click();
  await page.getByLabel(/^What they say/).fill('kikombe chekundu');
  await record(page);
  await button(page, 'Finish').click();
  await page.goto('/#/settings');
  const download = page.waitForEvent('download');
  await button(page, 'Save a backup file').click();
  const file = info.outputPath('library.glean');
  await (await download).saveAs(file);
  await expect(page.getByText(/^Saved as .+\.glean/)).toBeVisible();

  const context = await browser.newContext();
  await Accounts.in(context);
  const other = await context.newPage();
  await other.goto('/');
  await other.getByRole('link', { name: 'Restore a backup' }).click();
  await other.getByLabel('Restore from a file').setInputFiles(file);
  await expect(other.getByText('Restored. 1 added.')).toBeVisible();
  await other.getByLabel('Restore from a file').setInputFiles(file);
  await expect(other.getByText('Everything in that backup is already here.')).toBeVisible();

  await other.goto('/#/');
  await other.getByRole('link', { name: 'First words', exact: true }).click();
  await expect(other.getByRole('img', { name: 'Red cup' })).toBeVisible();
  await activity(other, 'Review').click();
  await expect(other.getByLabel('What they say')).toHaveValue('kikombe chekundu');
  await button(other, 'Pause').click();
  await position(other).fill('0.4');
  await button(other, 'Play').click();
  await expect(other.getByRole('heading', { name: 'Review complete' })).toBeVisible();
  await context.close();
});

test('a language that has only been started can be saved, and moves to another device', async ({ page, browser }, info) => {
  await page.goto('/#/settings');
  const save = button(page, 'Save a backup file');
  await expect(page.getByText('Nothing of your own yet')).toBeVisible();
  await expect(save).toBeDisabled();
  await page.goto('/#/');
  await page.getByLabel('Which language are you learning?').fill('Test language');
  await button(page, 'Begin').click();
  await expect(page.getByText('Where would you like to start?')).toBeVisible();
  await page.goto('/#/settings');
  await expect(page.getByText('1 language, no lessons yet')).toBeVisible();
  await button(page, 'Sign out').click();
  await expect(page.getByRole('dialog').getByText('Never backed up')).toBeVisible();
  await button(page, 'Stay signed in').click();
  const download = page.waitForEvent('download');
  await save.click();
  const file = info.outputPath('library.glean');
  await (await download).saveAs(file);
  await expect(page.getByText(/^Saved as .+\.glean/)).toBeVisible();

  const context = await browser.newContext();
  await Accounts.in(context);
  const other = await context.newPage();
  await restore(other, file);
  await expect(other.getByText('Restored 1 language.')).toBeVisible();
  await restore(other, file);
  await expect(other.getByText('Everything in that backup is already here.')).toBeVisible();
  await other.goto('/#/');
  await expect(button(other, 'Test language, change language')).toBeVisible();
  await context.close();
});

test('a library from the first release opens as it was, and so do its links', async ({ page }) => {
  await page.goto('/#/backup');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.getByLabel('Restore from a file').setInputFiles(firstRelease());
  await expect(page.getByText('Restored. 6 added.')).toBeVisible();
  await page.goto('/#/lesson/kitchen/interact');
  await expect(tiles(page)).toHaveText(['Pot', 'Cup', 'Spoon']);
  await page.goto('/#/lesson/kitchen/prepare');
  await button(page, 'Open Cup').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('What the speaker says')).toHaveValue('kikombe');
  await expect(sheet.getByLabel('Use Take 1')).toBeChecked(); // chosen then, though a newer one exists
  await expect(sheet.getByRole('button', { name: 'Bookmark' })).toHaveAttribute('aria-pressed', 'true');
});

test('a damaged backup is refused with an explanation', async ({ page }) => {
  await restore(page, { name: 'x.glean', mimeType: 'application/zip', buffer: Buffer.from('not a zip') });
  await expect(page.getByText('That isn’t a Glean backup, or it is damaged.')).toBeVisible();
});

test('a recording cut off by a crash is offered back, and so is one from before it', async ({ page, context }) => {
  // Closing a tab ends its microphone, and the app has just long enough to save. A crash leaves no such moment.
  await page.addInitScript(() => {
    const { set, ...rest } = Object.getOwnPropertyDescriptor(MediaRecorder.prototype, 'onstop')!;
    Object.defineProperty(MediaRecorder.prototype, 'onstop', {
      ...rest,
      set(handler: (event: Event) => void) {
        set!.call(this, (event: Event) => (window as unknown as { crashed?: boolean }).crashed || handler(event));
      },
    });
  });
  await fakeMicrophone(page);
  await newLesson(page);
  await paste(page, 'Cup');
  await cutOff(page, storeOf(ANA), 'Cup', 3, Date.now() - 60_000);
  await page.goto('/#/new');
  await button(page, 'Your own story').click();
  await button(page, 'Record').click();
  await expect.poll(() => recordingSeconds(page), { timeout: 12_000 }).toBeGreaterThanOrEqual(7); // the first copy is made after five seconds
  await page.evaluate(() => ((window as unknown as { crashed?: boolean }).crashed = true));
  await page.close();

  const again = await context.newPage();
  await again.goto('/#/library');
  await again.getByRole('link', { name: 'Lessons', exact: true }).click();
  const rescue = again.getByRole('region', { name: 'A recording was cut off before it was saved' });
  await expect(rescue).toContainText('in First words');
  await button(again, 'Discard').click();
  await expect(rescue).toContainText('in A story');
  await button(again, 'Keep it').click();
  await expect(again.getByText('The recording is safe.')).toBeVisible();
  await expect(again.getByLabel('Name of this recording')).toBeVisible();
  await button(again, 'Play').click();
  await expect.poll(async () => Number(await position(again).inputValue())).toBeGreaterThan(0.5);
});

test('two tabs show the same library', async ({ page, context }) => {
  await newLesson(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await paste(page, 'Cup\nSpoon');
  await expect(other.getByRole('button', { name: /^Open/ })).toHaveCount(2);
  await other.getByLabel('Lesson name').fill('Kitchen');
  await other.getByLabel('Lesson name').press('Enter');
  await expect(page.getByLabel('Lesson name')).toHaveValue('Kitchen');
});
