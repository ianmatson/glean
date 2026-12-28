import type { Page } from '@playwright/test';
import { button, expect, test } from './helpers';

/**
 * A phone browser slides its bars away and back, and the window's height goes with them. Here the window gets that much
 * taller or shorter and nothing says why, as in the apps that open a page in a window of their own.
 */
const PHONES = {
  'a phone': { width: 390, showing: 664, away: 745 },
  'a phone on its side': { width: 844, showing: 340, away: 390 },
  // Wider than it's tall until its bars are away.
  'a phone that unfolds': { width: 673, showing: 640, away: 720 },
};
const UPRIGHT = PHONES['a phone'];
const SIDEWAYS = PHONES['a phone on its side'];

const LESSON = '/#/lesson/sample-table';
const at = (activity: string) => `${LESSON}/${activity}`;
/** How many pictures each screen has, whatever the size of the window. */
const SCREENS: Record<string, number> = {
  '/#/': 7, [LESSON]: 6, '/#/library': 12, [at('record')]: 1, [at('review')]: 1, [at('quiz')]: 6, [at('compare')]: 6, [at('table')]: 2,
};

const controls = async (page: Page) => (await page.getByRole('group', { name: 'Controls' }).boundingBox())!;
/** Whether everything on the stage shows at once. */
const fits = (page: Page) => page.locator('main').evaluate((main) => main.scrollHeight <= main.clientHeight);

/**
 * How big each picture is, and where on the stage. A page that scrolls has no stage, and may still be finding room for those further down.
 * They come in any order and the same one can be there twice, so each goes by a number of its own, given once they're all in. One that's
 * taken away and put back gets another.
 */
async function pictures(page: Page): Promise<Record<string, number[]>> {
  const { pathname, hash } = new URL(page.url());
  const count = SCREENS[pathname + hash]!;
  const look = () => page.evaluate(async (count) => {
    // A slow machine can go a while without drawing anything. Until it does, the page hasn't heard of a new size, or moved.
    await new Promise(requestAnimationFrame);
    const all = [...document.querySelectorAll('img')].filter((img) => img.checkVisibility());
    if (all.length !== count || all.some((img) => !img.complete || !img.naturalWidth)) return null;
    // Even without motion a picture starts out where it would slide in from.
    if (document.getAnimations().some((animation) => animation.playState !== 'finished')) return null;
    const known = ((window as unknown as { known?: Map<Element, number> }).known ??= new Map());
    const stage = document.querySelector('[role="group"][aria-label="Controls"]');
    return Object.fromEntries(all.map((img) => {
      if (!known.has(img)) known.set(img, known.size + 1);
      const { left, top, width, height } = img.getBoundingClientRect();
      return [`${known.get(img)} ${img.src}`, [width, height, ...(stage ? [left, top] : [])].map((side) => Math.round(side * 10) / 10)];
    }));
  }, count);
  let last: Awaited<ReturnType<typeof look>> = null;
  await expect.poll(async () => {
    const now = await look();
    const same = !!now && JSON.stringify(now) === JSON.stringify(last);
    last = now;
    return same;
  }, { message: `all ${count} pictures in, in place, and the same twice`, intervals: [30, 30, 50, 100, 250] }).toBe(true);
  return last!;
}

/** Opens a screen afresh, when nothing is known of how tall the window gets. */
async function open(page: Page, address: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto('about:blank');
  await page.goto(address);
}

/** Long enough for a new size to have been taken for good. */
async function resize(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(300);
}

test.beforeEach(async ({ page }) => {
  // A review goes on to its next picture by itself once it has played one, so nothing gets to play.
  await page.addInitScript(() => { HTMLMediaElement.prototype.play = () => new Promise(() => {}); });
  await page.goto('/#/sample');
  await expect(page.getByLabel('Lesson name')).toBeVisible();
});

test.describe('on a phone', () => {
  test.beforeEach(({}, { project }) => test.skip(project.name === 'tablet', 'The phone has the same browser.'));

  for (const [name, how] of [['a phone', 'showing'], ['a phone', 'away'], ['a phone on its side', 'showing'], ['a phone that unfolds', 'showing']] as const) {
    test(`pictures hold still on ${name} that opened with its browser’s bars ${how}`, async ({ page }) => {
      test.slow(true, 'It opens every screen afresh.');
      const { width, showing, away } = PHONES[name];
      const [first, then] = how === 'showing' ? [showing, away] : [away, showing];
      for (const address of Object.keys(SCREENS)) {
        await open(page, address, width, first);
        const before = await pictures(page);
        await page.setViewportSize({ width, height: then });
        expect(await pictures(page), address).toEqual(before);
        await page.setViewportSize({ width, height: first });
        expect(await pictures(page), address).toEqual(before);
        await resize(page, width, then);
        expect(await pictures(page), address).toEqual(before);
      }
    });
  }

  test('nothing is out of reach when the bars come back over a screen that opened without them', async ({ page }) => {
    await open(page, at('quiz'), UPRIGHT.width, UPRIGHT.away);
    await pictures(page);
    await resize(page, UPRIGHT.width, UPRIGHT.showing);
    await expect(button(page, 'Show me')).toBeInViewport({ ratio: 1 });
    // The last picture is a scroll away, clear of the controls.
    const last = button(page, 'Picture 6');
    await last.scrollIntoViewIfNeeded();
    const { y, height } = (await last.boundingBox())!;
    expect(y + height).toBeLessThanOrEqual((await controls(page)).y);
    await last.click();
    await expect(page.getByRole('button', { name: /^Picture 6 / })).toBeDisabled();
    // The next screen fits the window as it turned out to be.
    for (const activity of ['record', 'quiz']) {
      await page.goto(at(activity));
      await pictures(page);
      expect(await fits(page), activity).toBe(true);
    }
  });

  test('turning a phone fits the pictures to it again', async ({ page }) => {
    for (const activity of ['review', 'quiz', 'table']) {
      await open(page, at(activity), UPRIGHT.width, UPRIGHT.showing);
      const before = await pictures(page);
      await resize(page, SIDEWAYS.width, SIDEWAYS.showing);
      const { y } = await controls(page);
      for (const [picture, [width, height, , top]] of Object.entries(await pictures(page))) {
        expect(top! + height!, activity).toBeLessThanOrEqual(y);
        expect([width, height], activity).not.toEqual(before[picture]?.slice(0, 2));
      }
      await resize(page, UPRIGHT.width, UPRIGHT.showing);
      expect(await pictures(page), activity).toEqual(before);
    }
  });

  test('a keyboard that takes some of the window leaves the picture alone, and what’s being written in view', async ({ page }) => {
    await open(page, at('record'), UPRIGHT.width, UPRIGHT.showing);
    const before = await pictures(page);
    const size = () => page.locator('main img').evaluate(({ clientWidth, clientHeight }: HTMLImageElement) => [clientWidth, clientHeight]);
    const whole = await size();
    const said = page.getByLabel('What they say');
    await said.click();
    await resize(page, UPRIGHT.width, UPRIGHT.showing - 290);
    await page.keyboard.type('a');
    expect(await size()).toEqual(whole);
    const { y, height } = (await said.boundingBox())!;
    expect(y).toBeGreaterThan(0);
    expect(y + height / 2).toBeLessThan((await controls(page)).y);
    // It goes a little at a time, after the last word is written.
    await said.blur();
    for (const left of [180, 90, 0]) await page.setViewportSize({ width: UPRIGHT.width, height: UPRIGHT.showing - left });
    await page.waitForTimeout(300);
    await page.locator('main').evaluate((main) => main.scrollTo(0, 0));
    expect(await pictures(page)).toEqual(before);
  });
});

test.describe('in a browser that says how tall it is with its bars showing', () => {
  test.use({ isMobile: true });

  test('pictures fit that height from the start', async ({ page }, { project }) => {
    test.skip(project.name !== 'phone', 'Only Chrome can be told to.');
    const chrome = await page.context().newCDPSession(page);
    const bars = (height: number) => chrome.send('Emulation.setSmallViewportHeightDifferenceOverride' as 'Page.enable', { difference: height } as never);
    for (const activity of ['record', 'quiz']) {
      await open(page, at(activity), UPRIGHT.width, UPRIGHT.showing);
      const before = await pictures(page);
      // Turned over and back, and by then the bars are away.
      await resize(page, SIDEWAYS.width, SIDEWAYS.showing);
      await bars(UPRIGHT.away - UPRIGHT.showing);
      await resize(page, UPRIGHT.width, UPRIGHT.away);
      expect(await pictures(page), activity).toEqual(before);
      await bars(0);
    }
  });
});

test.describe('with a mouse', () => {
  test.use({ hasTouch: false });

  test('pictures follow a window that’s being resized', async ({ page }, { project }) => {
    test.skip(project.name !== 'tablet');
    await open(page, at('review'), 1200, 900);
    const before = await pictures(page);
    await page.setViewportSize({ width: 1200, height: 560 });
    const [[, height, , top]] = Object.values(await pictures(page)) as [number[]];
    expect(height).toBeLessThan(Object.values(before)[0]![1]!);
    expect(top! + height!).toBeLessThanOrEqual((await controls(page)).y);
    await page.setViewportSize({ width: 1200, height: 900 });
    expect(await pictures(page)).toEqual(before);
  });
});
