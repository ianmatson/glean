import { button, expect, firstRelease, fitsWidth, restore, test } from './helpers';

test('bookmarks from every lesson come together, one language at a time', async ({ page }) => {
  await restore(page, firstRelease()); // another language, with a bookmark of its own
  await expect(page.getByText(/^Restored\./)).toBeVisible();
  await page.goto('/#/sample');
  await button(page, 'Open Lime').click();
  await button(page.getByRole('dialog'), 'Bookmark').click();
  await button(page.getByRole('dialog'), 'Close').click();
  // Whichever one is playing by now: Review goes on by itself.
  await page.goto('/#/lesson/sample-animals/review');
  await button(page, 'Bookmark').click();
  await button(page, 'Close').click();
  await button(page, 'Back to lessons').click();

  await page.getByRole('link', { name: '2 bookmarks to come back to' }).click();
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveCount(2);
  await expect(button(page, 'Open Lime')).toBeVisible();
  const practice = page.getByRole('toolbar', { name: 'Practice these' });
  await practice.getByRole('link', { name: 'Compare' }).click();
  await expect(page.getByRole('button', { name: /^Play (Lime|Cat|Dog|Bird|Cow|Goat|Chicken)$/ })).toHaveCount(2);
  await button(page, 'Close').click();
  await expect(button(page, 'Bookmarked')).toHaveAttribute('aria-pressed', 'true');

  // Knowing one is as easy as taking its bookmark off.
  await button(page, 'Bookmark').first().click();
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveCount(1);
  await expect(practice.getByRole('link', { name: 'Compare' })).toHaveAttribute('aria-disabled', 'true');

  await page.getByRole('button', { name: 'Indonesian, change language' }).click();
  await page.getByRole('menuitemradio', { name: /^Test language/ }).click();
  await expect(button(page, 'Open Cup')).toBeVisible();
});

test('a search narrows down what’s practiced, and is still there afterwards', async ({ page }) => {
  await page.goto('/#/sample');
  await expect(page.getByLabel('Lesson name')).toBeVisible();
  await page.goto('/#/library');
  await expect(page.getByRole('status').first()).toContainText('12');
  await page.getByRole('searchbox').fill('GULA');
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveCount(1);
  await expect(button(page, 'Open Sugar')).toBeVisible();
  await button(page, 'Clear search').click();
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveCount(12);

  await page.getByRole('button', { name: /^Lesson/ }).click();
  await page.getByRole('menuitemradio', { name: 'Six animals' }).click();
  await page.getByRole('searchbox').fill('ng');
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveCount(4); // kucing, anjing, burung, kambing
  await page.getByRole('toolbar', { name: 'Practice these' }).getByRole('link', { name: 'Review' }).click();
  await expect(page.getByRole('img', { name: '1 of 4' })).toBeVisible();
  await button(page, 'Close').click();
  await expect(page.getByRole('searchbox')).toHaveValue('ng');
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveCount(4);
  await fitsWidth(page);

  await page.getByRole('searchbox').fill('nothing like this');
  await expect(page.getByRole('heading', { name: 'Nothing matches' })).toBeVisible();
  await button(page, 'Show everything').click();
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveCount(12);
});
