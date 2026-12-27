import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { ANA, storeOf } from './accounts';
import { button, expect, fitsWidth, heard, listenIn, picture, restore, sounds, test, tone } from './helpers';

test.beforeEach(async ({ page }) => listenIn(page));

const SAID: Record<string, string> = { Lime: 'jeruk nipis', Glass: 'gelas', Spoon: 'sendok', Sugar: 'gula', Bottle: 'botol', Bread: 'roti' };
const listening = (page: Page) => page.getByRole('heading', { name: 'What does this mean?' });
const saying = (page: Page) => page.getByRole('heading', { name: 'How would you say this?' });
const show = (page: Page) => page.getByRole('button', { name: /^(Show answer|Hear the speaker)$/ });
const no = (page: Page) => page.getByRole('button', { name: /^No\. I forgot/ });
const effort = (page: Page) => page.getByRole('button', { name: /^With effort\. I remembered with effort/ });
const yes = (page: Page) => page.getByRole('button', { name: /^Yes\. I remembered right away/ });
const step = (page: Page, name: string) => page.getByRole('img', { name, exact: true });
/** The answers wait a moment, so a second tap on what was there before isn't one. */
const settled = (page: Page) => page.waitForTimeout(340);

/** Every answer kept on this device, as [item, direction, grade]. */
const kept = (page: Page) => page.evaluate(async (name) => {
  const finished = <T>(request: IDBRequest<T>) => new Promise<T>((resolve) => (request.onsuccess = () => resolve(request.result)));
  const db = await finished(indexedDB.open(name));
  const items = await finished<{ id: string; recall?: { direction: string; grade: string }[] }[]>(db.transaction('items').objectStore('items').getAll());
  db.close();
  return items.flatMap(({ id, recall = [] }) => recall.map(({ direction, grade }) => [id, direction, grade]));
}, storeOf(ANA));

interface Word { id: string; cue?: string; expression?: string; note?: string; photo?: Buffer; sound?: Buffer }
/** A lesson of these words, as a backup of it would be. */
function lessonOf(words: Word[], lesson: string) {
  const row = (id: string, extra: object) => ({ id, createdAt: 1767600000000, updatedAt: 1767600000000, ...extra });
  const files = new Map<string, { type: string; data: Buffer }>();
  const items = words.map(({ id, cue = '', expression = '', note = '', photo, sound }, order) => {
    if (photo) files.set(`${id}-photo`, { type: 'image/jpeg', data: photo });
    if (sound) files.set(`${id}-sound`, { type: 'audio/wav', data: sound });
    return row(id, { lessonId: lesson, order, cue, expression, note, image: photo ? { kind: 'blob', id: `${id}-photo` } : null, flagged: false, mainClipId: sound ? `${id}-clip` : null, right: 0, missed: 0 });
  });
  const clips = words.filter(({ sound }) => sound).map(({ id }) => row(`${id}-clip`, { itemId: id, media: { kind: 'blob', id: `${id}-sound` }, source: 'recorded', seconds: null }));
  const body = {
    format: 'glean-backup', version: 1, exportedAt: '2026-01-05T08:00:00.000Z',
    languages: [row('language', { name: 'Test language', sample: false })],
    lessons: [row(lesson, { languageId: 'language', title: 'A lesson', level: 'words', table: [], sample: false })],
    items, clips,
    media: [...files].map(([id, { type, data }]) => ({ id, type, sha256: createHash('sha256').update(data).digest('hex') })),
  };
  return { name: 'words.glean', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'library.json': strToU8(JSON.stringify(body)), ...Object.fromEntries([...files].map(([id, { data }]) => [`media/${id}`, new Uint8Array(data)])) }, { level: 0 })) };
}
async function practice(page: Page, words: Word[], lesson = 'lesson') {
  await restore(page, lessonOf(words, lesson));
  await expect(page.getByText(/^Restored\./)).toBeVisible();
  await page.goto(`/#/lesson/${lesson}/practice`);
}
const sound = (seconds: number) => tone(seconds).buffer;

test('a day’s words are a tap away, give nothing away, and come back when they should', async ({ page }) => {
  await page.goto('/#/sample');
  await expect(page.getByRole('link', { name: /^Recall/ })).toHaveText(/Recall\s*6 new/);
  await button(page, 'Back to lessons').click();
  const today = page.getByRole('link', { name: /^Recall/ });
  await expect(today).toHaveText(/12\s*new\s*Start/);
  await fitsWidth(page);

  await page.goto('/#/sample/practice');
  const asked: string[] = [];
  for (let i = 0; i < 6; i++) {
    await expect(step(page, `${i + 1} of 6`)).toBeVisible();
    await expect(listening(page).or(saying(page))).toBeFocused();
    if (await listening(page).isVisible()) {
      await expect.poll(async () => (await heard(page)).length).toBeGreaterThan(asked.length ? 0 : -1);
      // Not on the screen, not in what's read out, and not in anything else either.
      await expect(page.locator('main img, main [role="img"]')).toHaveCount(0);
      const all = await page.locator('main').innerHTML();
      for (const [cue, said] of Object.entries(SAID)) expect(all).not.toMatch(new RegExp(`>\\s*(${cue}|${said})\\s*<|"(${cue}|${said})"`));
      asked.push('listen');
    } else {
      const all = await page.locator('main').innerHTML();
      for (const said of Object.values(SAID)) expect(all).not.toContain(said);
      expect((await sounds(page)).going).toBe(0);
      asked.push('say');
    }
    await expect(yes(page)).toHaveCount(0);
    const before = (await heard(page)).length;
    const say = await saying(page).isVisible();
    await show(page).click();
    const answer = page.getByRole('group', { name: 'Answer' });
    await expect(answer).toBeFocused();
    await expect(answer).toHaveText(new RegExp(Object.entries(SAID).map(([cue, said]) => `^\\s*${said}\\s*${cue}\\s*$`).join('|')));
    await expect(page.locator('main img')).toHaveCount(1);
    if (say) await expect.poll(async () => (await heard(page)).length).toBe(before + 1);
    await expect(no(page)).toHaveAccessibleName(/again in 10 minutes$/);
    await expect(yes(page)).toHaveAccessibleName(/again in 2 days$/);
    await fitsWidth(page);
    await settled(page);
    await yes(page).click();
  }
  expect(new Set(asked)).toEqual(new Set(['listen', 'say']));
  await expect(page.getByRole('heading', { name: '6 practiced' })).toBeVisible();
  await expect(page.getByText('Nothing due right now')).toBeVisible();
  await expect(page.getByText(/^Next up (in \d+ hours?|tomorrow)$/)).toBeVisible();
  await expect(button(page, 'Keep going')).toHaveCount(0);
  await fitsWidth(page);
  expect(await kept(page)).toHaveLength(6);
  await page.getByRole('link', { name: 'Done' }).click();
  await expect(page.getByLabel('Lesson name')).toBeVisible();
  await button(page, 'Back to lessons').click();
  await expect(today).toHaveText(/6\s*new\s*Keep going/);

  // What's due is counted again as time goes by, and as soon as someone is back.
  await page.clock.setFixedTime(Date.now() + 3 * 86_400_000);
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(today).toHaveText(/6\s*due\s*·\s*6\s*new\s*Start/);
});

test('one that was missed comes round once more, a few words later', async ({ page }) => {
  await page.goto('/#/sample/practice');
  await expect(step(page, '1 of 6')).toBeVisible();
  await show(page).click();
  const answer = page.getByRole('group', { name: 'Answer' });
  const missed = await answer.innerText();
  await settled(page);
  await no(page).click();
  await expect(step(page, '2 of 7')).toBeVisible();
  for (let i = 2; i <= 4; i++) {
    await expect(step(page, `${i} of 7`)).toBeVisible();
    await show(page).click();
    await expect(answer).not.toHaveText(missed);
    await settled(page);
    await effort(page).click();
  }
  await expect(step(page, '5 of 7')).toBeVisible();
  await show(page).click();
  expect(await answer.innerText()).toBe(missed);
  await settled(page);
  await no(page).click(); // and that's all, however it went
  for (let i = 6; i <= 7; i++) {
    await expect(step(page, `${i} of 7`)).toBeVisible();
    await button(page, 'Skip').click();
  }
  await expect(page.getByRole('heading', { name: '4 practiced' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Missed on the first try' }).getByRole('listitem')).toHaveCount(1);
  expect(await kept(page)).toHaveLength(5);
  await button(page, 'Keep going').click(); // those that were skipped are still new
  await expect(step(page, '1 of 2')).toBeVisible();
});

test('skipping saves nothing, and a bookmark changes nothing', async ({ page }) => {
  await page.goto('/#/sample/practice');
  await expect(step(page, '1 of 6')).toBeVisible();
  await button(page, 'Bookmark').click();
  await expect(button(page, 'Bookmark')).toHaveAttribute('aria-pressed', 'true');
  await expect(step(page, '1 of 6')).toBeVisible();
  await show(page).click();
  await button(page, 'Bookmark').click();
  await expect(yes(page)).toBeVisible();
  for (let i = 0; i < 6; i++) await button(page, 'Skip').click();
  await expect(page.getByRole('heading', { name: 'No answers saved' })).toBeVisible();
  await expect(page.getByText('Skipped words are still here.')).toBeVisible();
  expect(await kept(page)).toEqual([]);
});

test('the keyboard does all of it, and a key held down answers once', async ({ page }) => {
  await page.goto('/#/sample/practice');
  await expect(step(page, '1 of 6')).toBeVisible();
  await page.keyboard.press('3'); // nothing to answer yet
  await page.keyboard.press('Space');
  await expect(yes(page)).toBeVisible();
  const before = (await sounds(page)).played.length;
  await page.keyboard.press('r');
  await expect.poll(async () => (await sounds(page)).played.length).toBeGreaterThan(before);
  await settled(page);
  for (let i = 0; i < 8; i++) await page.keyboard.down('3');
  await page.keyboard.up('3');
  await expect(step(page, '2 of 6')).toBeVisible();
  await expect.poll(() => kept(page)).toHaveLength(1);
  await page.keyboard.press('s');
  await expect(step(page, '3 of 6')).toBeVisible();

  // Twice in a row is once as well.
  await page.keyboard.press('Enter');
  await expect(yes(page)).toBeVisible();
  await settled(page);
  await yes(page).evaluate((node: HTMLElement) => { node.click(); node.click(); node.click(); });
  await expect(step(page, '4 of 6')).toBeVisible();
  expect(await kept(page)).toHaveLength(2);
});

test('a photo and a voice are enough, even a voice that’s over at once', async ({ page }) => {
  await page.goto('/');
  const photo = (await picture(page, 'a.jpg', '#4b9c95', 600)).buffer;
  await practice(page, [{ id: 'one', photo, sound: sound(0.02) }, { id: 'two', photo: (await picture(page, 'b.jpg', '#d9805f', 600)).buffer, sound: sound(0.02) }]);
  for (let i = 1; i <= 2; i++) {
    await expect(step(page, `${i} of 2`)).toBeVisible();
    const say = await saying(page).isVisible();
    if (say) {
      await expect(page.getByRole('img', { name: 'Picture' })).toBeVisible();
      await expect(button(page, 'Tap to listen')).toHaveCount(0);
      await button(page, 'Hear the speaker').click();
    } else {
      await expect(page.locator('main img')).toHaveCount(0);
      await expect(button(page, 'Hear it again')).toBeVisible();
      await button(page, 'Show answer').click();
      await expect(page.getByRole('img', { name: 'Picture' })).toBeVisible();
    }
    await expect(button(page, 'Hear it again')).toBeVisible();
    await expect(yes(page)).toHaveAttribute('aria-disabled', 'false');
    await settled(page);
    await yes(page).click();
  }
  await expect(page.getByRole('heading', { name: '2 practiced' })).toBeVisible();
  expect((await kept(page)).map(([, direction]) => direction).toSorted()).toEqual(['listen', 'say']);
});

test('words without a recording can be practiced, from the library as well', async ({ page }) => {
  await practice(page, [{ id: 'one', cue: 'Water', expression: 'maji', note: 'Also rain' }, { id: 'two', cue: 'Fire', expression: 'moto' }]);
  const pairs = { maji: 'Water', moto: 'Fire' };
  for (let i = 1; i <= 2; i++) {
    await expect(step(page, `${i} of 2`)).toBeVisible();
    const main = page.locator('main');
    const front = await main.innerText();
    const [word, meaning] = Object.entries(pairs).find(([said, cue]) => front.includes(said) || front.includes(cue))!;
    expect(front.includes(word)).toBe(await listening(page).isVisible());
    expect(front.includes(meaning)).toBe(await saying(page).isVisible());
    expect(front).not.toContain('Also rain');
    await show(page).click();
    await expect(main).toContainText(word);
    await expect(main).toContainText(meaning);
    await expect(page.getByRole('button', { name: /Hear|listen/ })).toHaveCount(0);
    await settled(page);
    await yes(page).click();
  }
  await expect(page.getByRole('heading', { name: '2 practiced' })).toBeVisible();
  expect((await sounds(page)).played).toEqual([]);
  await page.goto('/#/library?q=maji');
  const tools = page.getByRole('toolbar', { name: 'Practice these' });
  await expect(tools.getByRole('link', { name: 'Review' })).toHaveAttribute('aria-disabled', 'true');
  await tools.getByRole('link', { name: 'Recall' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing due right now' })).toBeVisible();
  await page.getByRole('link', { name: 'Done' }).click();
  await expect(page.getByRole('searchbox')).toHaveValue('maji');
});

test('a word from a story shows the line it was heard in only with its answer', async ({ page }) => {
  const row = (id: string, extra: object) => ({ id, createdAt: 1767600000000, updatedAt: 1767600000000, ...extra });
  const item = (id: string, extra: object) => row(id, { lessonId: 'story', order: 0, cue: '', expression: '', note: '', image: null, flagged: false, mainClipId: null, right: 0, missed: 0, ...extra });
  const body = {
    format: 'glean-backup', version: 2, exportedAt: '2026-01-05T08:00:00.000Z',
    languages: [row('language', { name: 'Test language', sample: false })],
    lessons: [row('story', { languageId: 'language', title: 'The trip home', level: 'stories', table: [], sample: false })],
    items: [
      item('telling', { cue: 'First telling', kind: 'telling', mainClipId: 'take', lines: [{ id: 'line', at: 0, text: 'Mto ulikuwa juu', checkedAt: null, marks: [] }] }),
      item('river', { order: 1, cue: 'River', expression: 'mto', note: 'The one by her house', origin: { itemId: 'telling', lineId: 'line', at: 0, context: 'Mto ulikuwa juu' } }),
    ],
    clips: [row('take', { itemId: 'telling', media: { kind: 'blob', id: 'voice' }, source: 'recorded', seconds: 1 })],
    media: [{ id: 'voice', type: 'audio/wav', sha256: createHash('sha256').update(sound(1)).digest('hex') }],
  };
  await restore(page, { name: 'story.glean', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'library.json': strToU8(JSON.stringify(body)), 'media/voice': new Uint8Array(sound(1)) })) });
  await expect(page.getByText(/^Restored\./)).toBeVisible();
  await page.goto('/#/lesson/story?view=words');
  const recall = page.getByRole('link', { name: /^Recall/ });
  await expect(recall).toHaveText(/Recall\s*1 new/);
  await fitsWidth(page);
  await recall.click();
  await expect(listening(page)).toBeVisible(); // the story itself isn't a word to be asked about
  await expect(step(page, '1 of 1')).toBeVisible();
  await expect(page.locator('main')).toContainText('mto');
  await expect(page.locator('main')).not.toContainText(/River|ulikuwa|by her house/);
  await show(page).click();
  for (const text of ['River', 'Mto ulikuwa juu', 'The one by her house']) await expect(page.locator('main')).toContainText(text);
});

test('nobody is asked about a recording that won’t play', async ({ page }) => {
  await page.goto('/');
  const photo = (await picture(page, 'a.jpg', '#4b9c95', 600)).buffer;
  const broken = Buffer.from('this was never a recording');
  await practice(page, [{ id: 'only', photo, sound: broken }]);
  await expect(listening(page)).toBeVisible();
  await expect(page.getByText('This recording won’t play.')).toHaveCount(1); // said once, where it matters
  await expect(show(page)).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Space');
  await expect(yes(page)).toHaveCount(0);
  await expect(page.locator('main img')).toHaveCount(0);
  await button(page, 'Try again').click();
  await expect(page.getByText('This recording won’t play.')).toBeVisible();
  await button(page, 'Skip').click();
  await expect(page.getByRole('heading', { name: 'No answers saved' })).toBeVisible();

  // If it's written down, it can be read instead.
  await practice(page, [{ id: 'written', cue: 'Water', expression: 'maji', sound: broken }], 'second');
  await expect(page.getByText('This recording won’t play, so read it instead.')).toBeVisible();
  await expect(page.locator('main')).toContainText('maji');
  await expect(page.locator('main')).not.toContainText('Water');
  await show(page).click();
  await expect(page.locator('main')).toContainText('Water');
  await settled(page);
  await yes(page).click();
  await expect(page.getByRole('heading', { name: '1 practiced' })).toBeVisible();
});

test('a sound the browser holds back waits for a tap', async ({ page }) => {
  await page.addInitScript(() => {
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      return (window as unknown as { tapped?: boolean }).tapped ? play.call(this) : Promise.reject(new DOMException('no', 'NotAllowedError'));
    };
    addEventListener('click', () => ((window as unknown as { tapped?: boolean }).tapped = true), { capture: true });
  });
  await page.goto('/#/sample/practice');
  await expect(listening(page)).toBeVisible();
  await expect(show(page)).toHaveAttribute('aria-disabled', 'true');
  await button(page, 'Tap to listen').click();
  await expect(show(page)).toHaveAttribute('aria-disabled', 'false');
  await show(page).click();
  await expect(yes(page)).toBeVisible();
});

test('a word that’s deleted or changed elsewhere makes way for the next', async ({ page, context }) => {
  await practice(page, ['maji', 'moto', 'jua', 'mti'].map((expression, i) => ({ id: expression, cue: ['Water', 'Fire', 'Sun', 'Tree'][i], expression })));
  await expect(step(page, '1 of 4')).toBeVisible();
  const now = async () => (await page.locator('main').innerText()).match(/maji|moto|jua|mti|Water|Fire|Sun|Tree/)![0];
  const cues: Record<string, string> = { maji: 'Water', moto: 'Fire', jua: 'Sun', mti: 'Tree' };
  const cueNow = async () => { const text = await now(); return cues[text] ?? text; };
  const other = await context.newPage();
  await other.goto('/#/lesson/lesson');

  const first = await cueNow();
  await other.getByRole('button', { name: `Open ${first}` }).click();
  await other.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('This word was deleted.')).toBeVisible();
  await expect(step(page, '1 of 3')).toBeVisible();
  await expect(page.locator('main')).not.toContainText(first);
  if (await other.getByRole('dialog').count()) await other.keyboard.press('Escape');

  const second = await cueNow();
  await show(page).click();
  await expect(yes(page)).toBeVisible();
  await other.getByRole('button', { name: `Open ${second}` }).click();
  await other.getByLabel('What the speaker says').fill('neno');
  await other.getByLabel('What the speaker says').press('Enter');
  await other.keyboard.press('Escape');
  await expect(page.getByText('This card changed. This attempt didn’t count.')).toBeVisible();
  await expect(step(page, '1 of 3')).toBeVisible(); // asked again, the way it's written now
  await expect(show(page)).toBeVisible();
  expect(await kept(page)).toEqual([]);

  await other.goto('/#/');
  await other.close();
});

test('leaving stops the sound', async ({ page }) => {
  await page.goto('/');
  await practice(page, [{ id: 'long', cue: 'Water', expression: 'maji', sound: sound(20) }]);
  await expect.poll(async () => (await sounds(page)).going).toBe(1);
  await button(page, 'Close').click();
  await expect(page.getByLabel('Lesson name')).toBeVisible();
  await expect.poll(async () => (await sounds(page)).going).toBe(0);
});

test('a lesson with nothing to pair up says what it needs', async ({ page }) => {
  await practice(page, [{ id: 'one', cue: 'Water' }]);
  await expect(page.getByRole('heading', { name: 'Nothing to practice yet' })).toBeVisible();
  await page.getByRole('link', { name: 'Go back' }).click();
  await expect(page.getByRole('link', { name: /^Recall/ })).toHaveAttribute('aria-disabled', 'true');
});

test('long phrases, large text and small windows all keep the answers in reach', async ({ page, context }, { project }) => {
  const long = 'Tulipofika sokoni asubuhi ile mvua ilikuwa inanyesha sana na hatukuweza kupata samaki wabichi';
  await practice(page, [{ id: 'one', cue: 'When we got to the market that morning it was raining hard and we could not find any fresh fish', expression: long, note: 'She laughs here.', sound: sound(1) }, { id: 'two', cue: 'Incomprehensibility', expression: 'Donaudampfschifffahrtsgesellschaft' }]);
  if (project.name !== 'webkit') {
    const chrome = await context.newCDPSession(page);
    await chrome.send('Page.enable');
    await chrome.send('Page.setFontSizes', { fontSizes: { standard: 24, fixed: 20 } });
  }
  /** Text wider than what it's in, and controls off the screen or on top of each other. */
  const faults = () => page.evaluate(() => {
    const found: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) found.push('too wide');
    for (const node of document.querySelectorAll<HTMLElement>('.session button, .session .large, .session .answer')) {
      const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
      const name = node.getAttribute('aria-label') || node.textContent!.trim().slice(0, 30);
      if (left < -1 || right > innerWidth + 1) found.push(`${name} is off the side`);
      if (node.closest('.floor') && (bottom > innerHeight || top < 0)) found.push(`${name} is out of reach`);
      if (node.matches('button') && Math.min(width, height) < 40) found.push(`${name} is ${width}×${height}`);
      if (node.scrollWidth > node.clientWidth + 1) found.push(`${name} spills over`);
    }
    return found;
  });
  for (const size of [{ width: 320, height: 568 }, { width: 667, height: 375 }, { width: 1280, height: 720 }]) {
    await page.setViewportSize(size);
    await page.goto('/#/library');
    await expect.poll(faults).toEqual([]);
    await page.goto('/#/lesson/lesson/practice');
    for (let i = 1; i <= 2; i++) {
      await expect(step(page, `${i} of 2`)).toBeVisible();
      await expect.poll(faults, { message: `asking at ${size.width}` }).toEqual([]);
      await show(page).click();
      await expect(yes(page)).toBeVisible();
      await expect.poll(faults, { message: `answering at ${size.width}` }).toEqual([]);
      await button(page, 'Skip').click();
    }
  }
});
