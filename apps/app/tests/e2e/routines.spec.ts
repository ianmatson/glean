import { activity, button, expect, fitsWidth, newLesson, paste, picture, test, tiles, tone } from './helpers';

test('a routine keeps its steps in order, on the page and on the table', async ({ page }) => {
  await newLesson(page, 'routine');
  const where = page.getByRole('textbox', { name: 'Where it happens' });
  // The hint should fit, and the field should grow when a longer description wraps.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 375, height: 667 });
  const fits = () => where.evaluate((box) => box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1);
  await expect(where).toHaveAttribute('placeholder', /\S/);
  await expect.poll(fits).toBe(true);
  const hintHeight = await where.evaluate((box) => box.clientHeight);
  await where.fill('In the kitchen before sunrise, making a pot of tea for everyone coming over for breakfast.');
  await expect.poll(() => where.evaluate((box) => box.clientHeight)).toBeGreaterThan(hintHeight);
  await expect.poll(fits).toBe(true);
  await page.setViewportSize(size);
  await page.getByLabel('Add a picture').setInputFiles(await picture(page, 'kitchen.jpg', '#964', 900));
  await expect(page.getByRole('img', { name: 'A routine, picture 1' })).toBeVisible();
  await paste(page, 'Light the stove\nPour the tea\nBoil the water');
  await expect(page.getByRole('button', { name: /^Open step/ })).toHaveCount(3);

  await button(page, 'More').click();
  await page.getByRole('menuitem', { name: 'Change the order' }).click();
  await button(page, 'Boil the water, 3 of 3').press('ArrowUp');
  await button(page, 'Done').click();
  const steps = page.getByRole('button', { name: /^Open step/ });
  await expect.poll(() => steps.evaluateAll((all) => all.map((step) => step.getAttribute('aria-label')))).toHaveLength(3);
  const order = await steps.evaluateAll((all) => all.map((step) => step.getAttribute('aria-label')!.replace(/^Open step \d+, /, '')));
  expect(order.indexOf('Boil the water')).toBeLessThan(2);
  await fitsWidth(page);

  await activity(page, 'Table').click();
  await expect(tiles(page)).toHaveCount(2);
  await button(page, 'Add the next one').click();
  await expect(tiles(page)).toHaveCount(3);
  await expect(tiles(page)).toHaveText(order);
  // Mixing up the steps of a routine would only get in the way.
  await expect(button(page, 'Mix')).toHaveCount(0);
  await expect(button(page, 'Add the next one')).toBeDisabled();
});

test('another way of telling it has words and recordings of its own', async ({ page }) => {
  await newLesson(page, 'routine');
  await paste(page, 'Boil the water\nPour the tea');
  await activity(page, 'Record').click();
  for (const words of ['chemsha maji', 'mimina chai']) {
    await page.getByLabel(/^What they say/).fill(words);
    await page.getByLabel('Import').setInputFiles(tone(1));
    await expect(page.getByText('Imported')).toBeVisible();
    await page.getByRole('button', { name: /^(Next|Finish)$/ }).click();
  }
  await expect(page.getByRole('heading', { name: 'All 2 recorded' })).toBeVisible();
  await page.getByRole('link', { name: 'Done' }).click();

  await button(page, 'Tell it another way').click();
  await page.getByRole('menuitem', { name: /^Questions and answers/ }).click();
  await expect(button(page, 'Questions and answers')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Not recorded yet')).toHaveCount(2);
  await expect(page.getByText('chemsha maji')).toHaveCount(0);
  await activity(page, 'Record').click();
  await page.getByLabel(/^What they say/).fill('unafanya nini?');
  await page.getByLabel('Import').setInputFiles(tone(1));
  await expect(page.getByText('Imported')).toBeVisible();
  await button(page, 'Close').click();
  await expect(page.getByText('unafanya nini?')).toBeVisible();

  await button(page, 'First telling').click();
  await expect(page.getByText('chemsha maji')).toBeVisible();
  await expect(page.getByText('unafanya nini?')).toHaveCount(0);

  // The front page brings all of it back together.
  await button(page, 'Back to lessons').click();
  await page.getByRole('link', { name: 'Review', exact: true }).first().click();
  await expect(page.getByRole('img', { name: '1 of 3' })).toBeVisible();
});
