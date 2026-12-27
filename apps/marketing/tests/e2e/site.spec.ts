import { expect, test, type Locator, type Page } from '@playwright/test';

const SITE = 'http://localhost:4174/';
const APP = 'http://localhost:4173/';
const PHONE = { width: 390, height: 844 };
const DESK = { width: 1440, height: 900 };
const OFTEN = { intervals: [100] }; // the shortest word lasts 0.8 seconds, and is easily missed

const lesson = (page: Page) => page.getByRole('group', { name: 'Two pictures to hear' });
const table = (page: Page) => page.getByRole('group', { name: 'Pictures on the table' });
const practice = (page: Page) => page.getByRole('group', { name: 'Find what you hear' });
const routine = (page: Page) => page.getByRole('region', { name: 'Next, ask how they make tea.' });
const story = (page: Page) => page.getByRole('region', { name: 'Then ask for a story.' });
const anyLanguage = (page: Page) => page.getByRole('region', { name: 'Any language, written or not.' });
const kept = (page: Page) => story(page).getByRole('group', { name: 'Words you kept' }).getByRole('button');
const speaking = (page: Page) => page.locator('.disc.on, .speaking'); // the disc that is lit
const notice = (page: Page) => page.getByRole('status').filter({ hasText: 'That sound didn’t load. Press it again.' });

/** A finger where there is a touch screen, a mouse where there isn't. */
const press = (target: Locator, options?: { trial: boolean }) => (test.info().project.use.hasTouch ? target.tap(options) : target.click(options));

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
  await expect(page.getByText('Record the words they teach you, then practice listening on your own, even if their language has no course.')).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Works offline after you sign in.')).toBeInViewport({ ratio: 1 });
  for (const name of ['Start a lesson', 'Try a sample lesson']) {
    const link = page.getByRole('link', { name }).first();
    await expect(link).toBeInViewport({ ratio: 1 });
    await press(link, { trial: true }); // nothing lies over it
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
  await expect(says).toHaveText('Yes, the glass. Press for another.');
  await expect(practice(page).getByText('gelas')).toHaveAttribute('aria-hidden', 'false');
  for (const name of ['bottle', 'bread', 'spoon']) {
    await press(hear);
    await choose(name);
  }
  await expect(says).toHaveText('You found all four. Press to go again.');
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
  await expect(says).toHaveText('Press the gold disc. Tap what you hear.'); // nothing was heard, so nothing was asked
  await expect(says).toHaveAttribute('aria-busy', 'false');
  await page.unroute('**/demo/glass.wav');
  await press(hear);
  await expect(says).toHaveText('Which one was it?');
  await press(practice(page).getByRole('button', { name: 'Choose the glass' }));
  await expect(says).toHaveText('Yes, the glass. Press for another.');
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
    await expect(line).toHaveText('Press a highlighted word to keep it.');
    const before = await layout();

    await press(word('Keep botol'));
    await expect(kept(page)).toHaveCount(2);
    await expect(line).toHaveText('botol is one of your words.');
    await expect.poll(sounding, OFTEN).toBe(1);
    await expect(speaking(page)).toHaveCount(0);
    await expect(page.locator('.carried')).toHaveCount(0); // it has landed
    await expect(kept(page).nth(1).getByText('botol')).toBeVisible();
    await press(kept(page).nth(1));
    await expect.poll(sounding, OFTEN).toBe(1);

    await press(word('Put it back'));
    expect(await sounding()).toBe(0);
    await expect(kept(page)).toHaveCount(1);
    await expect(line).toHaveText('Press a highlighted word to keep it.');

    // In any order, the pictures stand in the order of the story.
    for (const name of ['gula', 'botol']) await press(word(`Keep ${name}`));
    await expect(kept(page)).toHaveText([/roti/, /botol/, /gula/]);
    expect(await layout()).toEqual(before);

    for (const name of ['roti', 'gula', 'botol']) {
      await press(story(page).locator('.note').getByRole('button', { name: `Hear ${name}` }));
      await press(word('Put it back'));
    }
    await expect(kept(page)).toHaveCount(0);
    await expect(story(page).getByText('The words you keep go here.')).toBeVisible();
    expect(await layout()).toEqual(before);
  });
}

test('with a keyboard, putting a word back leads back to it in the story', async ({ page }) => {
  await page.goto('/');
  await story(page).getByRole('button', { name: 'Keep botol' }).focus();
  await page.keyboard.press('Enter');
  await expect(kept(page)).toHaveCount(2);
  await story(page).getByRole('button', { name: 'Put it back' }).focus();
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
  await expect(anyLanguage(page).getByText('The spelling, once you have it')).toBeVisible();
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
  for (const control of await page.locator('a:visible, button:visible, input:visible').all()) {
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
  expect(names.slice(-4)).toEqual(['Start a lesson', 'Try a sample lesson', 'Credits', 'Licenses']);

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
    const small = await page.locator('a:visible, button:visible, input:visible').evaluateAll((nodes) => nodes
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
  for (const name of ['Add a picture', 'Keep botol', 'Put it back', 'Play the steps']) {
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
      'Learn a language from someone you know.',
      'Start with two.',
      'The lesson ends. Their voice stays.',
      'Next, ask how they make tea.',
      'Then ask for a story.', 'Saturday mornings',
      'Any language, written or not.',
      'It stays with you.',
      'Who will you learn from?',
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

  test('the page says where lessons are kept, what signing in is for and how to move or recover a lesson', async ({ page, request }) => {
    await page.goto('/');
    await expect(page.getByText('Works offline after you sign in.')).toBeVisible();
    const yours = page.getByRole('region', { name: 'It stays with you.' });
    for (const fact of [
      'Your lessons, pictures and recordings stay in your browser. Glean uses your email to sign you in.',
      'Sign in while you have a connection. After that, Glean works without one.',
      'Save a backup file to move your lessons to another device, or to recover them if your browser is cleared. Keep it private: anyone with the file can open it.',
    ]) await expect(yours).toContainText(fact);
    // Everything that is served, with the descriptions and picture texts nobody sees on screen.
    const served = await (await request.get('/')).text();
    expect(served).toContain('Glean uses your email');
    expect(served).not.toMatch(/\bno (account|e-?mail|sign(ing)?[ -]?(in|up))|without (an account|signing in)|nothing is uploaded|passkey|\bguest\b/i);
  });
});

test('every link leads somewhere', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Open Glean' })).toHaveAttribute('href', APP);
  const links = new Set(await page.locator('a').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('href')!)));
  expect(links).toEqual(new Set(['/', APP, `${APP}#/sample`, '/demo/credits.txt', '/licenses.txt']));
  // The preview answers a missing file with the page itself, so the type matters.
  for (const path of ['/demo/credits.txt', '/licenses.txt']) expect((await request.get(path)).headers()['content-type'], path).toContain('text/plain');
});

test('a shared link has a title, a description and a picture of the right size', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Glean: learn a language from someone you know');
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
