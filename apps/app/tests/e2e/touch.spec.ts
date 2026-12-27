import type { Locator, Page } from '@playwright/test';
import { activity, button, expect, listenIn, newLesson, paste, sounds, test, tone } from './helpers';

// What a finger does differently from a mouse, and an older tablet from a new one.

/** A story with this many lines, all the same. */
async function story(page: Page, lines: number) {
  await newLesson(page, 'story');
  await page.getByLabel('Import').setInputFiles(tone(5));
  const line = (number: number) => page.getByRole('textbox', { name: new RegExp(`^Line ${number}\\b`) });
  await line(1).evaluate((node, lines) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', Array.from({ length: lines }, () => 'They crossed the wide river').join('\n'));
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, lines);
  await expect(line(lines)).toHaveValue('They crossed the wide river');
  return line;
}

test('the buttons for a line are about the word just pressed, and never cover it', async ({ page }) => {
  const line = await story(page, 24);
  /** Presses a word where it's drawn: the layer behind the text has the same words in the same places. */
  const press = async (number: number, word: string) => {
    await line(number).scrollIntoViewIfNeeded();
    const spot = await line(number).evaluate((node, word) => {
      const walker = document.createTreeWalker(node.parentElement!, NodeFilter.SHOW_TEXT);
      let text = walker.nextNode() as Text | null;
      while (text && !text.data.includes(word)) text = walker.nextNode() as Text | null;
      const range = document.createRange();
      range.setStart(text!, text!.data.indexOf(word));
      range.setEnd(text!, text!.data.indexOf(word) + word.length);
      const [at, box] = [range.getBoundingClientRect(), node.getBoundingClientRect()];
      return { x: at.left + at.width / 2 - box.left, y: at.top + at.height / 2 - box.top };
    }, word);
    await line(number).click({ position: spot });
  };
  await press(2, 'crossed');
  await expect(button(page, 'Ask about “crossed”')).toBeVisible();
  await press(2, 'river');
  await expect(button(page, 'Ask about “river”')).toBeVisible();
  await button(page, 'Done writing').click();

  // Right above the player, where the buttons are about to come up.
  const player = page.getByRole('group', { name: 'Controls' });
  const top = (await player.boundingBox())!.y;
  await line(12).evaluate((node, top) => scrollBy(0, node.getBoundingClientRect().bottom - top + 4), top);
  await press(12, 'wide');
  await expect(button(page, 'Ask about “wide”')).toBeVisible();
  const tools = page.getByRole('toolbar', { name: 'This line' });
  const clear = async (number: number) => {
    const [text, buttons] = [(await line(number).boundingBox())!, (await tools.boundingBox())!];
    return text.y + text.height <= buttons.y;
  };
  await expect.poll(() => clear(12)).toBe(true);
  await line(12).evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(node.value.length, node.value.length));
  for (let i = 0; i < 4; i++) await page.keyboard.press('Enter');
  await expect(line(16)).toBeFocused();
  await expect.poll(() => clear(16)).toBe(true);
});

test('what’s being written stays above a keyboard on the screen, and clear of the player', async ({ page }) => {
  // These browsers have no such keyboard, so this stands in for one: less of the page shows, and it’s as long as it was.
  await page.addInitScript(() => {
    let covered = 0;
    const view = Object.defineProperties(new EventTarget(), {
      width: { get: () => innerWidth }, height: { get: () => innerHeight - covered }, offsetTop: { value: 0 }, scale: { value: 1 },
    });
    Object.defineProperty(window, 'visualViewport', { get: () => view });
    addEventListener('keyboard', (event) => {
      covered = (event as CustomEvent<number>).detail;
      view.dispatchEvent(new Event('resize'));
    });
  });
  const free = Math.round(page.viewportSize()!.height * 0.55);
  const keyboard = (up: boolean) => page.evaluate((detail) => dispatchEvent(new CustomEvent('keyboard', { detail })), up ? page.viewportSize()!.height - free : 0);
  const edges = async (part: Locator) => {
    const { y, height } = (await part.boundingBox())!;
    return { top: Math.round(y), bottom: Math.round(y + height) };
  };
  /** Brings it up, and waits until these have made way for it. */
  const raise = async (controls: Locator) => {
    await keyboard(true);
    await expect.poll(async () => (await edges(controls)).bottom).toBeLessThanOrEqual(free);
  };
  const player = page.getByRole('group', { name: 'Controls' });

  const line = await story(page, 9);
  await line(9).click();
  await raise(player);
  const tools = page.getByRole('toolbar', { name: 'This line' });
  await expect.poll(async () => (await edges(line(9))).bottom - (await edges(tools)).top).toBeLessThanOrEqual(0);
  expect((await edges(line(9))).top).toBeGreaterThanOrEqual(0);
  await line(9).evaluate((node: HTMLTextAreaElement) => node.setSelectionRange(22, 27));
  await button(page, 'Ask about “river”').click();
  await button(page, 'Done writing').click();
  await keyboard(false);

  const tab = page.getByRole('radio', { name: /^To ask/ });
  if (await tab.isVisible()) {
    await tab.check();
    const answer = page.getByLabel('What river means');
    await answer.click();
    await raise(player);
    await expect.poll(async () => (await edges(answer)).bottom - (await edges(player)).top).toBeLessThanOrEqual(0);
    expect((await edges(answer)).top).toBeGreaterThanOrEqual(0);
  }

  await page.goto('/#/sample');
  await page.reload();
  await button(page, 'Open Lime').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Note').click();
  await raise(sheet);
  await expect.poll(async () => (await edges(sheet.getByLabel('Note'))).bottom).toBeLessThanOrEqual(free);
  expect((await edges(sheet.getByLabel('Note'))).top).toBeGreaterThan((await edges(sheet)).top);
  await expect(button(sheet, 'Close')).toBeInViewport();
});

test('the first tap makes a sound, even where nothing else may start one', async ({ page }) => {
  // As on an iPhone: silent until it has once been started by the end of a touch, a click or a key.
  await page.addInitScript(() => {
    let tapped = false;
    const free = new WeakSet<HTMLMediaElement>();
    for (const type of ['touchend', 'mousedown', 'click', 'keydown']) {
      addEventListener(type, () => {
        tapped = true;
        setTimeout(() => (tapped = false));
      }, true);
    }
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (!tapped && !free.has(this)) return Promise.reject(new DOMException('Not allowed', 'NotAllowedError'));
      free.add(this);
      return play.call(this);
    };
  });
  await listenIn(page);
  await page.goto('/#/sample');
  await button(page, 'Play Lime').click();
  await expect.poll(async () => (await sounds(page)).most).toBe(1);
  // And from then on they start by themselves.
  await page.reload();
  await activity(page, 'Quiz').click();
  await expect.poll(async () => (await sounds(page)).most).toBe(1);
});

/** The names of the first few, in order. */
const order = (page: Page) => page.getByRole('button', { name: /, \d+ of \d+$/ }).evaluateAll((all) => all.slice(0, 4).map((one) => one.getAttribute('aria-label')!.split(',')[0]));

test('a swipe scrolls past the cards, and a finger that rests on one moves it', async ({ page, context }, { project }) => {
  test.skip(project.name !== 'phone', 'Only Chrome can be given a finger that moves.');
  await newLesson(page);
  await paste(page, Array.from({ length: 24 }, (_, i) => `Card ${i + 1}`).join('\n'));
  await button(page, 'More').click();
  await page.getByRole('menuitem', { name: 'Change the order' }).click();
  await expect(button(page, 'Card 1, 1 of 24')).toBeVisible();
  const chrome = await context.newCDPSession(page);
  const middle = async (name: string) => {
    const { x, y, width, height } = (await button(page, name).boundingBox())!;
    return { x: x + width / 2, y: y + height / 2 };
  };
  const swipe = async (from: { x: number; y: number }, to: { x: number; y: number }, rest: number, stay = 0) => {
    await chrome.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    await page.waitForTimeout(rest);
    for (let i = 1; i <= 10; i++) {
      await chrome.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 10, y: from.y + ((to.y - from.y) * i) / 10 }] });
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(stay);
    await chrome.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const scrolled = () => page.evaluate(() => scrollY);

  const from = await middle('Card 1, 1 of 24');
  await swipe({ x: from.x, y: 520 }, { x: from.x, y: 160 }, 0);
  await expect.poll(scrolled).toBeGreaterThan(200);
  expect(await order(page)).toEqual(['Card 1', 'Card 2', 'Card 3', 'Card 4']);

  // The page glides on for a moment.
  let before = -1;
  await expect.poll(async () => {
    const last = before;
    before = await scrolled();
    return before === last;
  }, { intervals: [200] }).toBe(true);
  await page.evaluate(() => scrollTo(0, 0));
  await swipe(await middle('Card 1, 1 of 24'), await middle('Card 2, 2 of 24'), 350);
  await expect.poll(() => order(page)).toEqual(['Card 2', 'Card 1', 'Card 3', 'Card 4']);
  expect(await scrolled()).toBe(0);
  // Held at the edge, it takes the page along.
  const first = await middle('Card 2, 1 of 24');
  await swipe(first, { x: first.x, y: 650 }, 350, 700);
  expect(await scrolled()).toBeGreaterThan(300);
  expect(await order(page)).toEqual(['Card 1', 'Card 3', 'Card 4', 'Card 5']);
  await button(page, 'Done').click();
  const second = page.getByRole('button', { name: /^Open/ }).nth(1);
  await expect(second).toHaveAccessibleName('Open Card 3');
  await page.reload();
  await expect(second).toHaveAccessibleName('Open Card 3');
});

test('fields show all that’s in them on a tablet that can’t size them itself', async ({ page }) => {
  await page.addInitScript(() => {
    const { supports } = CSS;
    CSS.supports = (...asked: string[]) => !asked[0]?.includes('field-sizing') && supports.apply(CSS, asked as [string]);
    const older = new CSSStyleSheet();
    older.replaceSync('textarea { field-sizing: fixed !important; }');
    document.adoptedStyleSheets = [older];
  });
  await page.goto('/#/sample');
  const said = page.getByRole('dialog').getByLabel('What the speaker says');
  const hidden = () => said.evaluate((box) => box.scrollHeight - box.clientHeight);
  await button(page, 'Open Glass').click();
  await said.fill('Anayepanda miti hupanda matumaini kwa ajili ya wengine, hata kama hatawahi kuketi kivulini mwake.');
  await expect.poll(hidden).toBeLessThanOrEqual(1);
  // What's already written is there from the start, and still is once the tablet is turned.
  await button(page.getByRole('dialog'), 'Close').click();
  await page.getByRole('button', { name: /^Open Glass/ }).click();
  await expect.poll(hidden).toBeLessThanOrEqual(1);
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: height, height: width });
  await expect.poll(hidden).toBeLessThanOrEqual(1);
});

test('menus work on a tablet that has none of its own', async ({ page }) => {
  await page.addInitScript(() => {
    delete (HTMLElement.prototype as { popover?: unknown }).popover;
  });
  await page.goto('/#/sample');
  await button(page, 'More').click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(button(page, 'More')).toBeFocused();
  await button(page, 'More').click();
  await page.getByRole('heading', { level: 2 }).first().click(); // beside it
  await expect(menu).toHaveCount(0);
  await button(page, 'More').click();
  await menu.getByRole('menuitem', { name: 'Change the order' }).click();
  await expect(menu).toHaveCount(0);
  // The arrow keys do what dragging does.
  await button(page, 'Lime, 1 of 6').press('ArrowRight');
  await expect(button(page, 'Lime, 2 of 6')).toBeFocused();
  expect(await order(page)).toEqual(['Glass', 'Lime', 'Spoon', 'Sugar']);
});
