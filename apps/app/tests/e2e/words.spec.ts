import { activity, button, expect, fakeMicrophone, fitsWidth, newLesson, paste, picture, position, record, storedPictures, test, tiles } from './helpers';

test('the sample starts with two pictures and grows, and the table is remembered', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Try a sample lesson/ }).click();
  await activity(page, 'Table').click();
  await expect(tiles(page)).toHaveCount(2);
  await button(page, 'Add the next one').click();
  await expect(tiles(page)).toHaveCount(3);
  await fitsWidth(page);
  await page.reload();
  await expect(tiles(page)).toHaveCount(3);

  // Nothing between two people gives the word away, until someone taps to remember what a picture was for.
  await expect(page.getByText(/sendok|Spoon/)).toHaveCount(0);
  await button(page, 'Spoon').click();
  await expect(page.getByText('Spoon', { exact: true })).toBeVisible();
  await expect(page.getByText('sendok')).toHaveCount(0);
  await button(page, 'Take Spoon off the table').click();
  await expect(tiles(page)).toHaveCount(2);
});

test('the table holds as much as it’s asked to, in the size and order it’s asked to', async ({ page }) => {
  await page.goto('/#/sample/table');
  await button(page, 'More').click();
  await page.getByRole('menuitem', { name: 'Lay everything out' }).click();
  await expect(tiles(page)).toHaveCount(6);
  const places = () => tiles(page).evaluateAll((all) => Object.fromEntries(all.map((tile) => [tile.getAttribute('aria-label'), (tile.parentElement as HTMLElement).style.transform])));
  const before = await places();
  await button(page, 'Mix them up').click();
  await expect.poll(async () => JSON.stringify(await places()) !== JSON.stringify(before)).toBe(true);
  expect(Object.keys(await places()).toSorted()).toEqual(Object.keys(before).toSorted());

  const width = async () => (await tiles(page).first().boundingBox())!.width;
  const small = await width();
  await button(page, 'Size').click();
  await page.getByRole('menuitemradio', { name: '1 in a row' }).click();
  await expect.poll(width).toBeGreaterThan(small * 1.4);
  await fitsWidth(page);
  await button(page, 'More').click();
  await page.getByRole('menuitem', { name: 'Start again with two' }).click();
  await expect(tiles(page)).toHaveCount(2);
});

test('pointing needs no recording and counts a miss against the right picture', async ({ page }) => {
  await page.goto('/#/sample/table');
  await button(page, 'Point').click();
  await button(page, 'Glass').click();
  await button(page, 'Yes').click();
  await expect(page.getByText('1 of 1')).toBeVisible();
  await button(page, 'Glass').click();
  await button(page, 'No, another one').click();
  await button(page, 'Lime').click();
  await expect(page.getByText('1 of 2')).toBeVisible();
  await expect(page.getByText('Lime', { exact: true })).toBeVisible();

  await page.goto('/#/library?show=missed');
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveCount(1);
  await expect(button(page, 'Open Lime')).toBeVisible();
  // Finding it by ear says nothing about whether it's written right.
  await page.goto('/#/library?show=unchecked');
  await expect(button(page, 'Open Glass')).toBeVisible();
});

test('an own lesson keeps its pictures, every take and whatever was being recorded', async ({ page }) => {
  await fakeMicrophone(page);
  await page.goto('/');
  await page.getByLabel('Which language are you learning?').fill('Test language');
  await button(page, 'Begin').click();
  await page.getByLabel('Your own pictures').setInputFiles([await picture(page, 'red_cup.jpg', '#c33'), await picture(page, 'IMG_0412.jpg', '#33c')]);
  // A name that means something becomes the reminder. One a camera made up doesn't.
  await expect(button(page, 'Open Red cup')).toBeVisible();
  await button(page, 'Open Untitled').click();
  await page.getByLabel('Your reminder').fill('Blue pot');
  await button(page.getByRole('dialog'), 'Close').click();
  await expect(button(page, 'Open Blue pot')).toBeVisible();
  // Pictures are made smaller on the way in.
  expect(await storedPictures(page)).toEqual([[1600, 800], [1600, 800]]);

  await activity(page, 'Record').click();
  await record(page);
  await expect(page.getByText('Take 1')).toBeVisible();
  await record(page, 'Record another take', 1300);
  await expect(page.getByText('Take 2')).toBeVisible();
  await page.getByText('Use', { exact: true }).click();
  await expect(page.getByLabel('Use Take 1')).toBeChecked();
  await button(page, 'Delete Take 2').click();
  await expect(page.getByText('Take 2', { exact: true })).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(page.getByText('Take 2', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Use Take 1')).toBeChecked();
  await button(page, 'Next').click();

  // Leaving in the middle of a recording keeps it.
  await button(page, 'Record').click();
  await expect(page.getByRole('timer')).toBeVisible();
  await page.waitForTimeout(900);
  await button(page, 'Close').click();
  await expect(page.getByLabel('Lesson name')).toBeVisible();
  await expect(page.getByText('No recording yet')).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('button', { name: /^Play / })).toHaveCount(2);
  // What the microphone made can be moved through, not only played.
  await activity(page, 'Review').click();
  await button(page, 'Pause').click();
  await position(page).fill('0.6');
  await expect(position(page)).toHaveValue('0.6');
  await button(page, 'Play').click();
  await expect(page.getByRole('heading', { name: 'That’s all 2' })).toBeVisible();
});

test('a pasted list becomes a lesson, with its columns the right way round', async ({ page }) => {
  await newLesson(page);
  await page.getByRole('button', { name: 'Paste a list' }).click();
  await page.getByLabel('One on each line').fill('1. kikombe\tCup\n2. kijiko\tSpoon\n\n3. mlango\tDoor');
  await expect(page.getByRole('row')).toHaveCount(4);
  await button(page, 'Swap columns').click();
  await expect(page.getByRole('row', { name: 'Cup kikombe' })).toBeVisible();
  await button(page, 'Add 3').click();
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveText([/Cup/, /Spoon/, /Door/]);
  await fitsWidth(page);

  // Without a picture, the reminder is what goes on the table.
  await activity(page, 'Table').click();
  await expect(tiles(page)).toHaveText(['Cup', 'Spoon']);
  await expect(page.getByText('kikombe')).toHaveCount(0);
});

test('a speaker’s word is kept for exactly what was written', async ({ page }) => {
  await newLesson(page);
  await paste(page, 'Cup\tkikombe\nSpoon\tkijiko');
  await activity(page, 'Check').click();
  await button(page, 'That’s right').click();
  await expect(page.getByLabel('What they say')).toHaveValue('kijiko');
  await button(page, 'Fix it').click();
  await page.getByLabel('What they say').fill('kijiko kidogo');
  await button(page, 'That’s right').click();
  await expect(page.getByRole('heading', { name: 'Everything is checked' })).toBeVisible();
  await page.getByRole('link', { name: 'Done' }).click();
  await expect(activity(page, 'Check')).toContainText('All checked');

  await button(page, 'Open Cup').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText(/^Checked with a speaker on/)).toBeVisible();
  await sheet.getByLabel('What the speaker says').fill('kikombe!');
  await expect(sheet.getByText('Not checked with a speaker yet')).toBeVisible();
  await button(sheet, 'Close').click();
  await expect(activity(page, 'Check')).toContainText('1 to check');
});

test('a blocked microphone is explained and import still works', async ({ page }) => {
  await page.addInitScript(() => {
    MediaDevices.prototype.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await newLesson(page);
  await paste(page, 'Dog');
  await activity(page, 'Record').click();
  await button(page, 'Record').click();
  await expect(page.getByRole('alert')).toContainText('microphone is turned off');
  await page.getByLabel('Import').setInputFiles('public/animals/dog.wav');
  await expect(page.getByText('Imported')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await button(page, 'Finish').click();
  await expect(page.getByRole('heading', { name: 'Recorded' })).toBeVisible();
});

test('something deleted by mistake can be brought back', async ({ page }) => {
  await page.goto('/#/sample');
  await button(page, 'Open Sugar').click();
  await button(page.getByRole('dialog'), 'Delete').click();
  await button(page.getByRole('dialog'), 'Close').click();
  await expect(page.getByRole('heading', { name: '5 words' })).toBeVisible();
  await button(page, 'Undo').click();
  await expect(button(page, 'Open Sugar')).toBeVisible();

  await button(page, 'More').click();
  await page.getByRole('menuitem', { name: 'Delete lesson' }).click();
  await expect(page.getByRole('link', { name: /Six animals/ }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'On the table' })).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect(page.getByRole('link', { name: /On the table/ }).first()).toBeVisible();
});
