import { expect, test, type Locator, type Page } from '@playwright/test';
import { guide, providers } from '../../../../packages/connection-guide/copy';

const SITE = 'http://localhost:4174/';
const APP = 'http://localhost:4173/';
const ADDRESS = 'https://app.glean.ianm.app/api/mcp'; // the published one, even from a local copy
const PHONE = { width: 390, height: 844 };
const DESK = { width: 1440, height: 900 };
const OFTEN = { intervals: [100] }; // the shortest word lasts 0.8 seconds, and is easily missed

const lesson = (page: Page) => page.getByRole('group', { name: 'Two pictures to hear' });
const table = (page: Page) => page.getByRole('group', { name: 'Pictures on the table' });
const practice = (page: Page) => page.getByRole('group', { name: 'Find what you hear' });
const routine = (page: Page) => page.getByRole('region', { name: '“How do you make tea?”' });
const story = (page: Page) => page.getByRole('region', { name: 'Ask for a story.' });
const anyLanguage = (page: Page) => page.getByRole('region', { name: 'What if there’s no writing system?' });
const connect = (page: Page) => page.getByRole('region', { name: guide.siteHeading });
const kept = (page: Page) => story(page).getByRole('group', { name: 'Words you kept' }).getByRole('button');
const speaking = (page: Page) => page.locator('.disc.on, .speaking'); // the disc that is lit
const notice = (page: Page) => page.getByRole('status').filter({ hasText: 'That sound didn’t load. Press it again.' });

/** A finger where there is a touch screen, a mouse where there isn't. */
const press = (target: Locator) => (test.info().project.use.hasTouch ? target.tap() : target.click());

/** Waits until nothing on the page is still moving into place. */
const settled = (page: Page) => page.evaluate(async () => { await Promise.allSettled(document.getAnimations().map(({ finished }) => finished)); });

type Ears = { sounding(): number; cutShort(): number; interrupt(): void };

/** Follows the voices that are really sounding, so a highlight can't pass for one. */
async function listenIn(page: Page) {
  await page.addInitScript(() => {
    const made: HTMLAudioElement[] = [];
    let cut = 0;
    const real = (audio: HTMLAudioElement) => !audio.paused && audio.src.startsWith('blob:');
    window.Audio = new Proxy(window.Audio, {
      construct(Original, args: [string?]) {
        const audio = new Original(...args);
        const pause = audio.pause.bind(audio);
        audio.pause = () => { if (real(audio)) cut++; pause(); };
        made.push(audio);
        return audio;
      },
    });
    const ears: Ears = { sounding: () => made.filter(real).length, cutShort: () => cut, interrupt: () => made.forEach((audio) => audio.pause()) };
    Object.assign(window, { ears });
  });
  const ask = <K extends keyof Ears>(what: K) => page.evaluate((name) => (window as unknown as { ears: Ears }).ears[name](), what) as Promise<ReturnType<Ears[K]>>;
  return { sounding: () => ask('sounding'), cutShort: () => ask('cutShort'), interrupt: () => ask('interrupt') };
}

/** Keeps a recording from arriving until it is let go. */
async function hold(page: Page, recording: string) {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(`**/demo/${recording}.wav`, async (route) => { await held; await route.continue(); });
  return letGo;
}

for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1440, 900], [1920, 1080]] as const) {
  test(`everything loads from its own address and fits at ${width}px`, async ({ page }) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => { if (message.type() !== 'log' && message.type() !== 'info') problems.push(message.text()); });
    page.on('request', (request) => { if (/^(?!blob:|data:)/.test(request.url()) && !request.url().startsWith(SITE)) problems.push(request.url()); });
    page.on('response', (response) => { if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`); });
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const images = await page.locator('img:visible').all();
    expect(images.length).toBeGreaterThan(15);
    for (const image of images) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(problems).toEqual([]);
  });
}

test('nothing runs off the side at any width, with every picture out, every word kept and a long note', async ({ page }) => {
  await page.goto('/');
  for (let i = 0; i < 2; i++) await press(table(page).getByRole('button', { name: 'Add a picture' }));
  for (const word of ['botol', 'gula']) await press(story(page).getByRole('button', { name: `Keep ${word}` }));
  await anyLanguage(page).getByLabel('Your note').fill('W'.repeat(24));
  const wide: string[] = [];
  for (let width = 320; width <= 2560; width += width < 1000 ? 17 : 97) {
    await page.setViewportSize({ width, height: 800 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 0) wide.push(`${width}px by ${over}px`);
  }
  expect(wide).toEqual([]);
});

async function readsAtOnce(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Record a few words with someone who speaks it. Glean uses those recordings to quiz you later.')).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Works offline after you sign in.')).toBeInViewport({ ratio: 1 });
  for (const name of ['Start a lesson', 'Try a sample lesson']) {
    const link = page.getByRole('link', { name }).first();
    await expect(link).toBeInViewport({ ratio: 1 });
    await link.click({ trial: true }); // nothing lies over it
  }
}

// Phones with and without the browser's own bars, then tablets, laptops and a large screen.
for (const [width, height] of [[375, 667], [390, 664], [390, 844], [667, 375], [844, 390], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]] as const) {
  test(`the first screen at ${width} by ${height} says what Glean is and can be used without scrolling`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await settled(page);
    await readsAtOnce(page);
    for (const [name, word] of [['lime', 'jeruk nipis'], ['glass', 'gelas']] as const) {
      const picture = lesson(page).getByRole('button', { name });
      await expect(picture).toBeInViewport({ ratio: 1 });
      await expect(picture.getByText(word)).toBeInViewport({ ratio: 1 });
      await press(picture);
      await expect(picture).toHaveClass(/playing/);
    }
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
}

test('on the shortest phones the words and both links come first, with the pictures in sight', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 553 });
  await page.goto('/');
  await readsAtOnce(page);
  await expect(lesson(page).getByRole('button', { name: 'lime' })).toBeInViewport({ ratio: 0.5 });
});

/** Where every section, control and photograph is on the page, how it is cropped and which one it is.
    A browser may turn to a sharper copy it already has. That is the same photograph. */
const geometry = (page: Page) => page.evaluate(() => {
  const round = (n: number) => Math.round(n * 10) / 10;
  return [...document.querySelectorAll<HTMLElement>('header, section, footer, h1, h2, .pill, .scene, .screen, .panel, .frame, .picture, .pictures, .spread, .strip, .step, .poster, main img')].map((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    const name = `${node.closest('section')?.getAttribute('aria-labelledby') ?? 'first screen'} ${node.tagName.toLowerCase()}.${node.classList[0]}`;
    const box = [x, y + scrollY, width, height].map(round).join(' ');
    return node instanceof HTMLImageElement ? `${name} ${box} ${new URL(node.currentSrc || node.src).pathname.replace(/-\d+(?=\.webp$)/, '')} ${getComputedStyle(node).maskImage}` : `${name} ${box}`;
  });
});

/** Changes the height left for the page, as a toolbar does. In Chrome the screen stays the size it is.
    In WebKit it is resized as well, so this makes sure the page still takes it for the same kind of device. */
async function toolbar(page: Page) {
  const { width } = page.viewportSize()!;
  const device = () => page.evaluate(() => ['(pointer: coarse)', '(max-device-width: 500px), (max-device-height: 500px)'].map((query) => matchMedia(query).matches));
  const before = await device();
  expect(before[0], 'a touch screen').toBe(true);
  let resize = (height: number): Promise<unknown> => page.setViewportSize({ width, height });
  if (page.context().browser()!.browserType().name() === 'chromium') {
    const screen = await page.evaluate(() => ({ screenWidth: window.screen.width, screenHeight: window.screen.height }));
    const browser = await page.context().newCDPSession(page);
    resize = (height) => browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true, ...screen });
  }
  return async (height: number) => {
    await resize(height);
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height]);
    if (width >= 560) expect(await device(), 'the same kind of device').toEqual(before); // narrower than this, only a phone held upright
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
}

// Each height is listed with the toolbar out, on its way and gone.
test.describe('as a browser’s toolbar comes and goes', () => {
  test.use({ isMobile: true, hasTouch: true });

  for (const [device, width, heights, screen] of [
    ['a phone', 390, [664, 745, 797], [390, 844]],
    ['an Android phone', 412, [732, 790, 846], [412, 915]],
    ['a large phone', 430, [739, 830, 885], [430, 932]],
    ['an iPhone on its side', 844, [340, 365, 390], [390, 844]], // its screen is described as if held upright
    ['a large iPhone on its side', 932, [380, 405, 430], [430, 932]],
    ['an Android phone on its side', 915, [340, 365, 412], [915, 412]],
    ['a small folding phone, open', 673, [640, 680, 720], [673, 841]],
    ['a folding phone, open', 756, [683, 720, 760], [756, 832]],
    ['a folding phone, open on its side', 829, [590, 640, 690], [829, 690]],
    ['a tablet', 768, [940, 980, 1024], [768, 1024]],
    ['a large tablet', 1024, [1270, 1320, 1366], [1024, 1366]],
    ['a tablet on its side', 1180, [746, 780, 820], [820, 1180]],
    ['a wide tablet on its side', 1280, [680, 740, 800], [1280, 800]],
  ] as const) {
    test.describe(device, () => {
      test.use({ viewport: { width, height: heights[0] }, contextOptions: { screen: { width: screen[0], height: screen[1] } } });
      test('starts with the whole first screen, and nothing moves, grows or is cropped again', async ({ page }) => {
        await page.goto('/');
        await settled(page);
        await readsAtOnce(page);
        for (const name of ['lime', 'glass']) await expect(lesson(page).getByRole('button', { name })).toBeInViewport({ ratio: 1 });
        const setHeight = await toolbar(page);

        for (let i = 0; i < 2; i++) await table(page).getByRole('button', { name: 'Add a picture' }).click();
        for (const word of ['botol', 'gula']) await story(page).getByRole('button', { name: `Keep ${word}` }).click();
        for (const image of await page.locator('main img').all()) {
          await image.scrollIntoViewIfNeeded();
          await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth)).toBeGreaterThan(0);
        }
        await expect(speaking(page)).toHaveCount(0);
        await settled(page);

        // A whole round of practice fits, and is where a change above would push the page along.
        const pictures = practice(page).locator('.pictures');
        await pictures.evaluate((node) => node.scrollIntoView({ block: 'center' }));
        await expect(pictures).toBeInViewport({ ratio: 1 });
        const before = await geometry(page);
        const place = await pictures.boundingBox();
        const fetched: string[] = [];
        page.on('request', (request) => fetched.push(request.url()));
        for (const height of [heights[1], heights[2], heights[1], heights[0]]) {
          await setHeight(height);
          await settled(page);
          expect(await geometry(page), `${width} by ${height}`).toEqual(before);
          expect(await pictures.boundingBox(), `${width} by ${height}`).toEqual(place);
        }
        expect(fetched).toEqual([]); // no photograph is fetched again at another size
      });
    });
  }

  // No shape is safe to rely on: a toolbar, a keyboard or a split screen can leave any height at all.
  for (const width of [320, 360, 480, 600, 640, 720, 768, 834, 900, 1024, 1180, 1366]) {
    test.describe(`${width}px wide`, () => {
      test.use({ viewport: { width, height: 540 }, contextOptions: { screen: { width, height: 1400 } } });
      test('looks the same at any height, with the pictures to press on the tablet in the photograph', async ({ page, browserName }) => {
        await page.goto('/');
        await settled(page);
        const setHeight = await toolbar(page);
        const before = await geometry(page);
        // WebKit's screen shrinks with the page, and a wide one under 500px tall is a phone on its side.
        const short = browserName === 'chromium' || width < 560 ? [300, 420, 470] : [];
        for (const height of [...short, 600, 660, 720, 800, 900, 1000, 1200, 1400, 540]) {
          await setHeight(height);
          expect(await geometry(page), `${width} by ${height}`).toEqual(before);
        }
        const scene = await page.locator('.scene').evaluate((node) => {
          const photo = node.querySelector('img')!;
          const [box, tablet] = [photo, node.querySelector('.screen')!].map((part) => part.getBoundingClientRect()) as [DOMRect, DOMRect];
          return {
            wide: photo.naturalWidth > photo.naturalHeight,
            stretched: box.width / box.height / (photo.naturalWidth / photo.naturalHeight),
            tablet: [(tablet.x - box.x) / box.width, (tablet.y - box.y) / box.height],
          };
        });
        expect(scene.stretched).toBeCloseTo(1, 2);
        const [left, top] = scene.wide ? [0.4948, 0.3076] : [0.2461, 0.6296];
        expect(scene.tablet[0]).toBeCloseTo(left, 2);
        expect(scene.tablet[1]).toBeCloseTo(top, 2);
      });
    });
  }
});

test.describe('with a mouse', () => {
  test.use({ isMobile: false, hasTouch: false });
  test('in a window on a computer, the first screen and the pictures still fit the height there is', async ({ page }) => {
    const sizes: number[][] = [];
    for (const height of [640, 900]) {
      await page.setViewportSize({ width: 1440, height });
      await page.goto('/');
      await settled(page);
      await readsAtOnce(page);
      for (const group of [table(page), practice(page)]) {
        await group.evaluate((node) => node.scrollIntoView({ block: 'center' }));
        await expect(group).toBeInViewport({ ratio: 1 });
      }
      sizes.push([(await table(page).boundingBox())!.height, (await practice(page).boundingBox())!.height]);
    }
    expect(sizes[1]![0]).toBeGreaterThan(sizes[0]![0]!);
    expect(sizes[1]![1]).toBeGreaterThan(sizes[0]![1]!);
  });
});

test('voices load and play only when pressed, one at a time, and nothing is stored', async ({ page }) => {
  const sounds: string[] = [];
  page.on('request', (request) => { if (request.url().endsWith('.wav')) sounds.push(new URL(request.url()).pathname); });
  const { sounding } = await listenIn(page);
  await page.goto('/');
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  expect(sounds).toEqual([]);

  await press(lesson(page).getByRole('button', { name: 'glass' }));
  await expect.poll(sounding, OFTEN).toBe(1);
  const lime = table(page).getByRole('button', { name: 'lime' });
  await press(lime);
  await expect(speaking(page)).toHaveCount(1);
  await expect(lime).toHaveClass(/playing/);
  await expect.poll(sounding, OFTEN).toBe(1);
  await expect(speaking(page)).toHaveCount(0); // it reached the end
  expect(await sounding()).toBe(0);
  expect(sounds).toEqual(['/demo/glass.wav', '/demo/lime.wav']);
  expect(await page.evaluate(async () => [localStorage.length, sessionStorage.length, document.cookie, (await indexedDB.databases()).length])).toEqual([0, 0, '', 0]);
});

test('a new word silences the last one at once, even while its own sound is on its way', async ({ page }) => {
  const { sounding, cutShort } = await listenIn(page);
  const letGo = await hold(page, 'glass');
  await page.goto('/');
  const glass = lesson(page).getByRole('button', { name: 'glass' });
  await press(lesson(page).getByRole('button', { name: 'lime' }));
  await expect.poll(sounding, OFTEN).toBe(1);
  await press(glass);
  expect([await sounding(), await cutShort()]).toEqual([0, 1]);
  await expect(speaking(page)).toHaveCount(1);
  await expect(glass).toHaveClass(/playing/);
  letGo();
  await expect.poll(sounding, OFTEN).toBe(1);
  await expect(speaking(page)).toHaveCount(0);
});

test('however quickly words are pressed, only the last one speaks', async ({ page }) => {
  const { sounding, cutShort } = await listenIn(page);
  const letGo = await hold(page, '*');
  await page.goto('/');
  const [lime, glass] = ['lime', 'glass'].map((name) => lesson(page).getByRole('button', { name })) as [Locator, Locator];
  for (const picture of [lime, glass, lime, glass]) await press(picture);
  letGo(); // both arrive together
  await expect.poll(sounding, OFTEN).toBe(1);
  await expect(speaking(page)).toHaveCount(1);
  await expect(glass).toHaveClass(/playing/);
  expect(await cutShort()).toBe(0); // the others never began

  for (let i = 0; i < 3; i++) await press(glass);
  expect(await sounding()).toBeLessThanOrEqual(1);
  await expect(speaking(page)).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(await sounding()).toBe(0);
});

for (const [problem, respond] of [
  ['never arrives', null],
  ['comes back as a web page', { contentType: 'text/html', body: '<p>Not found</p>' }],
  ['is damaged', { contentType: 'audio/wav', body: 'not a recording' }],
] as const) {
  test(`a sound that ${problem} says so and can be tried again`, async ({ page }) => {
    const { sounding } = await listenIn(page);
    await page.route('**/demo/sugar.wav', (route) => (respond ? route.fulfill(respond) : route.abort()));
    await page.goto('/');
    await press(table(page).getByRole('button', { name: 'Add a picture' }));
    const sugar = table(page).getByRole('button', { name: 'sugar' });
    await press(sugar);
    await expect(notice(page)).toBeVisible();
    await expect(speaking(page)).toHaveCount(0);
    await expect(sugar.getByText('gula')).toBeHidden(); // nobody has heard it yet
    await page.unroute('**/demo/sugar.wav');
    await press(sugar);
    await expect.poll(sounding, OFTEN).toBe(1);
    await expect(notice(page)).toBeHidden();
    await expect(sugar.getByText('gula')).toBeVisible();
  });
}

test('a sound that takes too long is given up on, and the message about it goes by itself', async ({ page }) => {
  await page.clock.install();
  await hold(page, 'glass');
  await page.goto('/');
  const glass = lesson(page).getByRole('button', { name: 'glass' });
  await press(glass);
  await page.clock.runFor(9_000);
  await expect(glass).toHaveClass(/playing/);
  await page.clock.runFor(2_000);
  await expect(notice(page)).toBeVisible();
  await expect(speaking(page)).toHaveCount(0);
  await page.clock.runFor(6_000);
  await expect(notice(page)).toBeHidden();
});

for (const [what, happen] of [
  ['A call that cuts in', (page: Page, ears: Awaited<ReturnType<typeof listenIn>>) => ears.interrupt()],
  // Browsers can keep a page as it was and bring it back.
  ['Leaving the page', (page: Page) => page.evaluate(() => void dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))],
] as const) {
  test(`${what} ends the voice and leaves nothing waiting for it`, async ({ page }) => {
    const ears = await listenIn(page);
    await page.goto('/');
    const play = routine(page).getByRole('button', { name: 'Play the steps' });
    await press(play);
    await expect.poll(ears.sounding, OFTEN).toBe(1);
    await happen(page, ears);
    await expect(speaking(page)).toHaveCount(0);
    expect(await ears.sounding()).toBe(0);
    await expect(play).toBeVisible();
    await expect(notice(page)).toBeHidden(); // nothing was wrong with the sound
    await page.waitForTimeout(900);
    await expect(speaking(page)).toHaveCount(0); // the rest of the steps don't follow
    await press(play);
    await expect.poll(ears.sounding, OFTEN).toBe(1);
  });
}

for (const [device, viewport] of [['a phone', PHONE], ['a desktop', DESK]] as const) {
  test(`the table opens with two pictures, makes room for more and clears again on ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    const pictures = table(page).getByRole('button', { name: /^Hear the word for/ });
    await expect(pictures).toHaveCount(2); // the ones put away can't be reached
    for (const [count, name, word] of [[3, 'sugar', 'gula'], [4, 'spoon', 'sendok']] as const) {
      await press(table(page).getByRole('button', { name: 'Add a picture' }));
      await expect(pictures).toHaveCount(count);
      const picture = table(page).getByRole('button', { name });
      await expect(picture).not.toHaveAccessibleName(new RegExp(word));
      await press(picture);
      await expect(picture).toHaveAccessibleName(new RegExp(word)); // hearing it writes it
      await expect(picture.getByText(word)).toBeVisible();
      await expect.poll(() => pictures.evaluateAll((nodes) => Math.min(...nodes.map((node) => node.getBoundingClientRect().width)))).toBeGreaterThan(150);
    }
    await press(table(page).getByRole('button', { name: 'Back to two' }));
    await expect(pictures).toHaveCount(2);
    await expect(speaking(page)).toHaveCount(0);
  });
}

test('practice asks by ear, says a missed word again and finishes with all four found', async ({ page }) => {
  const { sounding } = await listenIn(page);
  await page.goto('/');
  const says = practice(page).locator('.says');
  const hear = practice(page).getByRole('button', { name: 'Hear a word' });
  const choose = (name: string) => press(practice(page).getByRole('button', { name: `Choose the ${name}` }));
  await press(hear);
  await expect(says).toHaveText('Listen.');
  await expect(says).toHaveText('Which one was it?');
  await expect(says).toHaveAttribute('aria-busy', 'false'); // the word is over

  await choose('spoon');
  await expect(says).toHaveText('Not that one. Listen again.');
  await expect(practice(page).locator('.voice')).toHaveClass(/speaking/);
  await expect.poll(sounding, OFTEN).toBe(1);

  await choose('glass');
  await expect(says).toHaveText('Yes, the glass. Play the next word.');
  await expect(practice(page).getByText('gelas')).toHaveAttribute('aria-hidden', 'false');
  for (const name of ['bottle', 'bread', 'spoon']) {
    await press(hear);
    await choose(name);
  }
  await expect(says).toHaveText('You got all four. Play again?');
  await press(hear);
  await expect(says).toHaveText('Which one was it?');
  await expect(practice(page).locator('.found')).toHaveCount(0);
});

test('a round isn’t stuck when its word doesn’t load', async ({ page }) => {
  await page.route('**/demo/glass.wav', (route) => route.abort());
  await page.goto('/');
  const says = practice(page).locator('.says');
  const hear = practice(page).getByRole('button', { name: 'Hear a word' });
  await press(hear);
  await expect(notice(page)).toBeVisible();
  await expect(says).toHaveText('Press play, then pick the picture.'); // nothing was heard, so nothing was asked
  await expect(says).toHaveAttribute('aria-busy', 'false');
  await page.unroute('**/demo/glass.wav');
  await press(hear);
  await expect(says).toHaveText('Which one was it?');
  await press(practice(page).getByRole('button', { name: 'Choose the glass' }));
  await expect(says).toHaveText('Yes, the glass. Play the next word.');
});

test('a routine plays its steps in order, stops when asked, and gives way to a step you press', async ({ page }) => {
  const { sounding } = await listenIn(page);
  await page.goto('/');
  const steps = routine(page).getByRole('listitem').getByRole('button');
  await expect(steps).toHaveText([/Pour tea into a glass\s+gelas/, /Squeeze in some lime\s+jeruk nipis/, /Add a little sugar\s+gula/, /Stir it with a spoon\s+sendok/]);
  const play = routine(page).getByRole('button', { name: 'Play the steps' });
  await press(play);
  for (const step of await steps.all()) {
    await expect(step).toHaveAttribute('aria-current', 'step');
    await expect(speaking(page)).toHaveCount(1);
    await expect.poll(sounding, OFTEN).toBe(1);
  }
  await expect(play).toBeVisible();
  await expect(speaking(page)).toHaveCount(0);

  await press(play);
  await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
  await press(routine(page).getByRole('button', { name: 'Stop' }));
  expect(await sounding()).toBe(0);
  await expect(play).toBeVisible();
  await expect(speaking(page)).toHaveCount(0);

  await press(play);
  await press(steps.nth(3));
  await expect(steps.nth(3)).toHaveAttribute('aria-current', 'step');
  await expect(play).toBeVisible();
  await expect(speaking(page)).toHaveCount(0);
  await page.waitForTimeout(900);
  await expect(speaking(page)).toHaveCount(0); // the rest of the routine doesn't follow
});

for (const [device, viewport] of [['a phone', PHONE], ['a desktop', DESK]] as const) {
  test(`a word in the story can be kept as a picture, heard, put back and kept again on ${device}`, async ({ page }) => {
    const { sounding } = await listenIn(page);
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const line = story(page).getByRole('status');
    const word = (name: string) => story(page).getByRole('button', { name });
    const layout = () => page.evaluate(() => [
      document.documentElement.scrollHeight,
      ...[...document.querySelectorAll<HTMLElement>('.note button')].flatMap((part) => [part.offsetLeft, part.offsetTop, part.offsetWidth]),
    ]);
    await expect(story(page).getByText('There was always a lump of')).toBeVisible();
    await expect(kept(page)).toHaveAccessibleName('Hear the word for bread roti'); // one is kept from the start
    await expect(line).toHaveText('Select a highlighted word to save it.');
    const before = await layout();

    await press(word('Keep botol'));
    await expect(kept(page)).toHaveCount(2);
    await expect(line).toHaveText('botol saved.');
    await expect.poll(sounding, OFTEN).toBe(1);
    await expect(speaking(page)).toHaveCount(0);
    await expect(page.locator('.carried')).toHaveCount(0); // it has landed
    await expect(kept(page).nth(1).getByText('botol')).toBeVisible();
    await press(kept(page).nth(1));
    await expect.poll(sounding, OFTEN).toBe(1);

    await press(word('Remove'));
    expect(await sounding()).toBe(0);
    await expect(kept(page)).toHaveCount(1);
    await expect(line).toHaveText('Select a highlighted word to save it.');

    // In any order, the pictures stand in the order of the story.
    for (const name of ['gula', 'botol']) await press(word(`Keep ${name}`));
    await expect(kept(page)).toHaveText([/roti/, /botol/, /gula/]);
    expect(await layout()).toEqual(before);

    for (const name of ['roti', 'gula', 'botol']) {
      await press(story(page).locator('.note').getByRole('button', { name: `Hear ${name}` }));
      await press(word('Remove'));
    }
    await expect(kept(page)).toHaveCount(0);
    await expect(story(page).getByText('No saved words yet.')).toBeVisible();
    expect(await layout()).toEqual(before);
  });
}

test('with a keyboard, putting a word back leads back to it in the story', async ({ page }) => {
  await page.goto('/');
  await story(page).getByRole('button', { name: 'Keep botol' }).focus();
  await page.keyboard.press('Enter');
  await expect(kept(page)).toHaveCount(2);
  await story(page).getByRole('button', { name: 'Remove' }).focus();
  await page.keyboard.press('Enter');
  await expect(story(page).getByRole('button', { name: 'Keep botol' })).toBeFocused();
});

test('what you hear can be written your own way, and it goes nowhere', async ({ page }) => {
  await page.goto('/');
  const requests: string[] = [];
  page.on('request', (request) => { if (!request.url().startsWith('blob:') && !request.url().startsWith('data:')) requests.push(new URL(request.url()).pathname); });
  await anyLanguage(page).scrollIntoViewIfNeeded();
  const note = anyLanguage(page).getByLabel('Your note');
  await expect(note).toHaveValue('guh-LAHSS');
  await expect(anyLanguage(page).getByText('Spelling', { exact: true })).toBeVisible();
  await press(anyLanguage(page).getByRole('button', { name: 'Hear the word for glass' }));
  await expect(speaking(page)).toHaveCount(1);

  await press(note);
  await page.keyboard.type('ge-lass, like a glass'); // the example gives way to it
  await page.keyboard.press('Enter');
  await expect(note).not.toBeFocused();
  await expect(note).toHaveValue('ge-lass, like a glass');
  expect(await note.evaluate((node: HTMLInputElement) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0); // seen whole
  expect(requests.filter((path) => !/^\/(table|assets|icon)/.test(path))).toEqual(['/demo/glass.wav']);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);

  await note.fill(' ');
  await note.blur();
  await expect(note).toHaveValue('guh-LAHSS');
});

test('the keyboard reaches everything in order, and you can see where it is', async ({ page, browserName }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const names: string[] = [];
  for (const control of await page.locator('a:visible, button:visible, input:visible, summary:visible').all()) {
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab'); // Safari passes over links without it
    await expect(control).toBeFocused();
    const name = await control.evaluate((node) => (node instanceof HTMLInputElement ? node.value : node.textContent!.trim().replace(/\s+/g, ' ')));
    names.push(name);
    // A ring can be declared and still be clipped or covered, so compare the pixels.
    const box = (await control.boundingBox())!;
    const clip = { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: box.width + 16, height: box.height + 16 };
    const focused = await page.screenshot({ clip });
    await control.evaluate((node: HTMLElement) => node.blur());
    expect(focused.equals(await page.screenshot({ clip })), `${name} looks the same with focus`).toBe(false);
    await control.focus();
  }
  expect(names.slice(1, 6)).toEqual(['Open Glean', 'Start a lesson', 'Try a sample lesson', 'Hear the word for lime jeruk nipis', 'Hear the word for glass gelas']);
  expect(names).toContain('guh-LAHSS');
  expect(names.slice(-5)).toEqual(['Start a lesson', 'Try a sample lesson', guide.footerLink, 'Credits', 'Licenses']);

  await lesson(page).getByRole('button', { name: 'glass' }).focus();
  await page.keyboard.press('Enter');
  await expect(lesson(page).getByRole('button', { name: 'glass' })).toHaveClass(/playing/);
});

for (const width of [320, 390, 1440]) {
  test(`everything that can be pressed is at least 44px each way at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await press(story(page).getByRole('button', { name: 'Keep gula' })); // brings out the way back
    await expect(kept(page)).toHaveCount(2);
    await settled(page);
    const small = await page.locator('a:visible, button:visible, input:visible, summary:visible').evaluateAll((nodes) => nodes
      .map((node) => ({ name: node.textContent!.trim(), box: node.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 44 || box.height < 44)
      .map(({ name, box }) => `${name} ${box.width}×${box.height}`));
    expect(small).toEqual([]);
  });
}

test('with less motion, voices still play and nothing travels', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
  await expect(page.locator('.waiting')).toHaveCount(0);
  const moving = () => page.evaluate(() => document.getAnimations()
    .filter((animation) => Number(animation.effect!.getComputedTiming().duration) > 160)
    .map((animation) => (animation instanceof CSSTransition ? animation.transitionProperty : 'animation'))
    .filter((property) => property !== 'opacity' && property !== 'color'));
  for (const name of ['Add a picture', 'Keep botol', 'Remove', 'Play the steps']) {
    await press(page.getByRole('button', { name }));
    expect(await moving(), name).toEqual([]);
    await expect(page.locator('.carried'), name).toHaveCount(0);
  }
  await expect(speaking(page)).toHaveCount(1);
});

test('in high contrast, the colors the page asks you to look for are still there', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari has no such mode');
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/');
  const color = (target: Locator) => target.evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(await color(practice(page).getByRole('button', { name: 'Hear a word' }))).toBe('rgb(239, 180, 49)'); // the gold disc
  const word = (name: string) => color(story(page).locator('.note').getByText(name));
  const [highlighted, plain] = [await word('botol'), await word('roti')];
  expect(highlighted).not.toBe(plain);
  expect(await word('gula')).toBe(highlighted);
});

test('scrolling is left to the visitor', async ({ page }) => {
  await page.setViewportSize(DESK);
  await page.goto('/');
  await page.mouse.move(720, 450);
  for (const distance of [500, 1000, 1500]) {
    await page.mouse.wheel(0, 500);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(distance);
  }
  expect(await page.evaluate(() => [...document.querySelectorAll('body *')].filter((node) => getComputedStyle(node).position === 'sticky').length)).toBe(0);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the whole page can be read and its links open the published app', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading')).toHaveText([
      'How do you learn a language without a course?',
      'Start with two pictures.',
      'Practice between lessons.',
      '“How do you make tea?”',
      'Ask for a story.', 'Saturday mornings',
      'What if there’s no writing system?',
      'Where do my lessons go?',
      guide.siteHeading, guide.setupHeading,
      'What’s on your table?',
    ]);
    for (const heading of await page.getByRole('heading').all()) await expect(heading).toBeVisible();
    for (const [name, count, href] of [
      ['Open Glean', 1, 'https://app.glean.ianm.app/'],
      ['Start a lesson', 2, 'https://app.glean.ianm.app/'],
      ['Try a sample lesson', 2, 'https://app.glean.ianm.app/#/sample'],
    ] as const) {
      const links = page.getByRole('link', { name });
      await expect(links).toHaveCount(count);
      for (const link of await links.all()) await expect(link).toHaveAttribute('href', href);
    }
  });

  test('an app can be connected by hand', async ({ page }) => {
    await page.goto('/#connect');
    await expect(connect(page).getByText(ADDRESS, { exact: true })).toBeVisible();
    await expect(connect(page).getByRole('button', { name: /copy/i })).toHaveCount(0); // they couldn't do anything
    for (const { name, steps } of providers) {
      await press(connect(page).locator('summary').getByText(name, { exact: true }));
      await expect(connect(page).getByText(steps[0]!, { exact: true })).toBeVisible();
    }
    await expect(connect(page).getByRole('link', { name: guide.appLink })).toHaveAttribute('href', 'https://app.glean.ianm.app/#/connections');
  });

  test('the page says where lessons are kept, what signing in is for and how to move or recover a lesson', async ({ page, request }) => {
    await page.goto('/');
    await expect(page.getByText('Works offline after you sign in.')).toBeVisible();
    const yours = page.getByRole('region', { name: 'Where do my lessons go?' });
    for (const fact of [
      'Sign in with your email while you’re online. Glean saves lessons in your browser so you can record and practice offline.',
      'Sign in with the same email on your other devices. Glean syncs lessons, photos and recordings by default. You can pause sync in Settings.',
      'Deletions sync too. Save a backup in Settings and keep it somewhere private. Anyone with the file can open it.',
    ]) await expect(yours).toContainText(fact);
    // Everything that is served, with the descriptions and picture texts nobody sees on screen.
    const served = await (await request.get('/')).text();
    expect(served).toContain('Sign in with your email');
    expect(served).not.toMatch(/turn on (cloud )?sync|sync is optional/i);
    expect(served).not.toMatch(/\bno (account|e-?mail|sign(ing)?[ -]?(in|up))|without (an account|signing in)|nothing is uploaded|passkey|\bguest\b/i);
  });
});

test('every link leads somewhere', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Open Glean' })).toHaveAttribute('href', APP);
  const links = new Set(await page.locator('a').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')!)));
  expect(links).toEqual(new Set(['/', APP, `${APP}#/sample`, `${APP}#/connections`, '#connect', ...providers.flatMap(({ link }) => link?.href ?? []), '/demo/credits.txt', '/licenses.txt']));
  // The preview answers a missing file with the page itself, so the type matters.
  for (const path of ['/demo/credits.txt', '/licenses.txt']) expect((await request.get(path)).headers()['content-type'], path).toContain('text/plain');
});

for (const [device, viewport] of [['a phone', PHONE], ['a desktop', DESK]] as const) {
  test(`before signing in, the footer leads to everything needed to connect an app on ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await press(page.getByRole('contentinfo').getByRole('link', { name: guide.footerLink }));
    await expect(page).toHaveURL(`${SITE}#connect`);
    await expect(connect(page).getByRole('heading', { name: guide.siteHeading })).toBeInViewport({ ratio: 1 });
    for (const text of [ADDRESS, guide.permissions, guide.sync, guide.tryPrompt]) await expect(connect(page).getByText(text, { exact: true })).toBeVisible();
    await expect(connect(page).getByRole('link', { name: guide.appLink })).toHaveAttribute('href', `${APP}#/connections`);

    for (const { name, steps, link } of providers) {
      const app = connect(page).locator('details').filter({ has: page.locator('summary').getByText(name, { exact: true }) });
      await expect(app.getByRole('listitem').first()).toBeHidden();
      await press(app.locator('summary'));
      await expect(app.getByRole('listitem')).toHaveText([...steps]);
      for (const step of await app.getByRole('listitem').all()) await expect(step).toBeVisible();
      if (!link) continue;
      const there = app.getByRole('link', { name: link.label });
      await expect(there).toHaveAttribute('href', link.href);
      await expect(there).toHaveAttribute('target', '_blank'); // the steps stay open here
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test('an address that ends in #connect opens there', async ({ page }) => {
  await page.goto('/#connect');
  await expect(connect(page).getByRole('heading', { name: guide.siteHeading })).toBeInViewport({ ratio: 1 });
});

const selected = (page: Page) => page.evaluate(() => getSelection()!.toString().trim());

test('the address and the prompt are copied exactly, and the button says so', async ({ page }) => {
  // Only what the page hands over is checked, so the clipboard of whoever runs this is left alone.
  await page.addInitScript(() => {
    const copies: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void copies.push(text) } });
    Object.assign(window, { copies });
  });
  await page.goto('/');
  for (const label of [guide.copyAddress, guide.copyPrompt]) {
    const button = connect(page).getByRole('button', { name: label });
    const { width } = (await button.boundingBox())!;
    await button.focus();
    await page.keyboard.press('Enter');
    const done = connect(page).getByRole('button', { name: guide.copied });
    await expect(done).toBeFocused();
    expect((await done.boundingBox())!.width).toBe(width);
    await expect(connect(page).getByRole('status').filter({ hasText: guide.copied })).toHaveCount(1);
    await expect(button).toBeVisible(); // it goes back, ready for another
  }
  expect(await page.evaluate(() => (window as unknown as { copies: string[] }).copies)).toEqual([ADDRESS, guide.tryPrompt]);
});

for (const why of ['refused', 'missing']) {
  test(`where copying is ${why}, the text is selected and the page says what to do`, async ({ page }) => {
    await page.addInitScript((refused) => {
      Object.defineProperty(navigator, 'clipboard', { value: refused ? { writeText: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) } : undefined });
    }, why === 'refused');
    await page.goto('/');
    for (const [label, text] of [[guide.copyAddress, ADDRESS], [guide.copyPrompt, guide.tryPrompt]] as const) {
      await press(connect(page).getByRole('button', { name: label }));
      await expect.poll(() => selected(page)).toBe(text);
      await expect(connect(page).getByRole('status').filter({ hasText: guide.copyFailed }).first()).toBeInViewport({ ratio: 1 });
      await expect(connect(page).getByRole('button', { name: guide.copied })).toHaveCount(0);
    }
  });
}

test('a shared link has a title, a description and a picture of the right size', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Glean | Learn a language without a course');
  const meta = (name: string) => page.locator(`meta[name="${name}"], meta[property="${name}"]`).getAttribute('content');
  const published = 'https://glean.ianm.app/';
  expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toBe(published);
  expect(await meta('og:url')).toBe(published);
  expect(await meta('twitter:card')).toBe('summary_large_image');
  for (const name of ['description', 'og:title', 'og:description', 'og:image:alt']) expect((await meta(name))?.length, name).toBeGreaterThan(20);
  expect(await meta('description')).toContain('Works offline after you sign in.');

  const size = (path: string) => page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, path);
  const card = (await meta('og:image'))!;
  expect(card.startsWith(published)).toBe(true);
  expect(await size(new URL(card).pathname)).toEqual([Number(await meta('og:image:width')), Number(await meta('og:image:height'))]);
  expect(await size((await page.locator('link[rel="apple-touch-icon"]').getAttribute('href'))!)).toEqual([180, 180]);
  await size((await page.locator('link[rel="icon"]').getAttribute('href'))!);
});
