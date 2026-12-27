import { activity, button, expect, fitsWidth, heard, listenIn, newLesson, paste, position, sounds, test, tone, whichShows } from './helpers';

test.beforeEach(async ({ page }) => listenIn(page));

test('a quiz asks about every word once, never names the pictures, and offers the misses again', async ({ page }) => {
  await page.goto('/#/sample');
  await activity(page, 'Quiz').click();
  const choices = page.getByRole('button', { name: /^Picture \d/ });
  const asked: string[] = [];
  for (let i = 0; i < 6; i++) {
    await expect(page.getByRole('img', { name: `${i + 1} of 6` })).toBeVisible();
    await expect(choices).toHaveCount(6);
    if (!i) await expect(page.getByText(/^(Lime|Glass|Spoon|Sugar|Bottle|Bread|jeruk nipis|gelas|sendok|gula|botol|roti)$/)).toHaveCount(0);
    await expect.poll(async () => (await heard(page)).at(-1)).not.toBe(asked.at(-1));
    const word = (await heard(page)).at(-1)!;
    asked.push(word);
    await expect.poll(() => whichShows(choices, word)).toBeGreaterThan(-1);
    const index = await whichShows(choices, word);
    const right = choices.nth(index);
    if (i === 0) {
      await choices.nth((index + 1) % 6).click();
      await expect(page.getByText('Not that one. Listen again.')).toBeVisible();
      await right.click();
      await button(page, 'Next').click();
    } else if (i === 1) {
      await button(page, 'Show me').click();
      await expect(right).toHaveAccessibleName(/Right$/);
      await button(page, 'Next').click();
    } else await right.click(); // and it goes on by itself
  }
  expect(asked.toSorted()).toEqual(['Bottle', 'Bread', 'Glass', 'Lime', 'Spoon', 'Sugar']);
  await expect(page.getByRole('heading', { name: '4 of 6 the first time' })).toBeVisible();
  await fitsWidth(page);
  await button(page, 'Try these again').click();
  await expect(page.getByRole('img', { name: '1 of 2' })).toBeVisible();
});

test('the front page plays the last lesson, one word after another', async ({ page }) => {
  await page.goto('/#/sample');
  await button(page, 'Back to lessons').click();
  const again = page.getByRole('region', { name: 'On the table' });
  await button(again, 'Hear it').click();
  await expect(button(again, 'Stop')).toBeVisible();
  await expect(again.getByText('jeruk nipis')).toBeVisible();
  await button(again, 'Hear the next one').click();
  await expect(again.getByText('gelas')).toBeVisible();
  await expect.poll(() => heard(page)).toEqual(['Lime', 'Glass']);
  await fitsWidth(page);
});

test('two sounds can be compared back and forth, and never overlap', async ({ page }) => {
  await page.goto('/#/sample');
  await activity(page, 'Compare').click();
  await expect(button(page, 'Play the other one')).toBeDisabled();
  await button(page, 'Play Lime').click();
  await expect.poll(async () => (await sounds(page)).going).toBe(1);
  await button(page, 'Play Bread').click();
  await expect.poll(async () => (await sounds(page)).going).toBe(1);
  await button(page, 'Play the other one').click();
  await button(page, 'Play the other one').click();
  await page.keyboard.press('1');
  await expect.poll(() => heard(page)).toEqual(['Lime', 'Bread', 'Lime', 'Bread', 'Lime']);
  await expect.poll(async () => (await sounds(page)).going).toBe(0);
  expect((await sounds(page)).most).toBe(1);

  // With the words away, there's only the sound to go by.
  await expect(page.getByText('jeruk nipis').first()).toBeVisible();
  await button(page, 'Words').click();
  await expect(page.getByText('jeruk nipis')).toHaveCount(0);
});

test('listening leaves room to say it back, then goes on by itself', async ({ page }) => {
  await page.goto('/#/sample');
  await activity(page, 'Listen').click();
  await page.getByRole('button', { name: /^Pause to say it back/ }).click();
  await page.getByRole('menuitemradio', { name: '1 s pause' }).click();
  await expect(page.getByText('Say it back', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: '2 of 6' })).toBeVisible();
  await expect(page.getByText('Listen', { exact: true })).toBeVisible();
  await button(page, 'Pause').click();
  await expect(page.getByText('Paused', { exact: true })).toBeVisible();
  await button(page, 'Next').click();
  await expect(page.getByRole('img', { name: '3 of 6' })).toBeVisible();
  await expect(page.getByText('sendok')).toBeVisible();
  await expect.poll(async () => (await sounds(page)).going).toBe(1);

  await button(page, 'Shuffle').click(); // what's playing stays, and it's first of a new order
  await expect(page.getByText('sendok')).toBeVisible();
  for (let i = 0; i < 6; i++) await button(page, 'Next').click();
  await expect(page.getByRole('heading', { name: 'That’s all 6' })).toBeVisible();
  await fitsWidth(page);
  await button(page, 'Go again').click();
  await expect(page.getByRole('img', { name: '1 of 6' })).toBeVisible();
});

test('review can be moved through, slowed down and written in while it plays', async ({ page }) => {
  await newLesson(page);
  await paste(page, 'A long one\nA short one');
  await activity(page, 'Record').click();
  await page.getByLabel('Import').setInputFiles(tone(20));
  await expect(page.getByText('Imported')).toBeVisible();
  await button(page, 'Next').click();
  await page.getByLabel('Import').setInputFiles(tone(1));
  await expect(page.getByText('Imported')).toBeVisible();
  await button(page, 'Finish').click();
  await page.getByRole('link', { name: 'Done' }).click();

  await activity(page, 'Review').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await position(page).fill('12');
  await button(page, 'Forward 3 seconds').click();
  await expect.poll(async () => Number(await position(page).inputValue())).toBeGreaterThan(14.9);
  await button(page, 'Back 3 seconds').click();
  await expect.poll(async () => Number(await position(page).inputValue())).toBeLessThan(14.5);
  await page.getByRole('button', { name: /^Speed/ }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Normal' })).toBeFocused(); // the arrow keys go on from the one that's on
  await page.getByRole('menuitemradio', { name: '0.5×' }).click();
  await expect(page.getByRole('button', { name: 'Speed, 0.5×' })).toBeVisible();

  await page.getByLabel('What they say').fill('ndefu sana');
  await page.getByLabel('What they say').press('Enter');
  await expect(button(page, 'Pause')).toBeVisible(); // writing doesn't stop the voice
  await button(page, 'Pause').click();
  const place = await position(page).inputValue();
  await button(page, 'Play').click();
  expect(Number(await position(page).inputValue())).toBeGreaterThanOrEqual(Number(place));
  expect((await sounds(page)).rate).toBe(0.5);

  await button(page, 'Words').click();
  await expect(page.getByLabel('What they say')).toHaveCount(0);
  await button(page, 'Show what’s written').click();
  await expect(page.getByLabel('What they say')).toHaveValue('ndefu sana');

  // Back goes to the start of this one first.
  await button(page, 'Next').click();
  await button(page, 'Previous').click();
  await expect(page.getByRole('heading', { name: /That’s all/ })).toHaveCount(0);
  await page.waitForTimeout(400); // a choice is kept a moment after it's made
  await page.reload();
  await button(page, 'Words').click();
  await expect(page.getByLabel('What they say')).toHaveValue('ndefu sana');
});

test('a sound the browser holds back waits for a tap, and says so', async ({ page }) => {
  // Opened from a link or a reload, nobody has touched the page yet.
  await page.addInitScript(() => {
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      return (window as unknown as { tapped?: boolean }).tapped ? play.call(this) : Promise.reject(new DOMException('no', 'NotAllowedError'));
    };
    addEventListener('click', () => ((window as unknown as { tapped?: boolean }).tapped = true), { capture: true });
  });
  await page.goto('/#/sample/listen');
  await expect(page.getByText('Tap the disc to begin')).toBeVisible();
  await button(page, 'Play').click();
  await expect(page.getByText('Listen', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: '2 of 6' })).toBeVisible();
});

test('a set too small for something says what it needs', async ({ page }) => {
  await newLesson(page);
  await paste(page, 'Cup');
  await expect(page.getByRole('link', { name: /^Compare/ })).toHaveAttribute('aria-disabled', 'true');
  await page.goto(`${page.url()}/quiz`);
  await expect(page.getByRole('heading', { name: 'Nothing recorded yet' })).toBeVisible();
  await page.getByRole('link', { name: 'Record' }).click();
  await page.getByLabel('Import').setInputFiles(tone(1));
  await expect(page.getByText('Imported')).toBeVisible();
  await page.goto(page.url().replace(/record.*/, 'compare'));
  await expect(page.getByRole('heading', { name: 'Comparing needs two recordings' })).toBeVisible();
  await page.goto(page.url().replace(/compare.*/, 'quiz'));
  await expect(page.getByRole('heading', { name: 'A quiz needs two that look different' })).toBeVisible();
  await page.getByRole('link', { name: 'Go back' }).click();
  await expect(page.getByLabel('Lesson name')).toBeVisible();
});
