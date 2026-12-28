import type { Page } from '@playwright/test';
import { activity, button, expect, firstRelease, restore, signOut, test, tiles } from './helpers';

/** What a person would trip over: something off the side, a control without a name or too small to tap, text cut off in a field, more or less than one main heading. */
const faults = (page: Page) => page.evaluate(() => {
  const found: string[] = [];
  const shown = (node: Element) => node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !node.closest('.hidden, [inert]');
  const describe = (node: Element) => `${node.tagName.toLowerCase()} "${(node.getAttribute('aria-label') || node.textContent || '').trim().slice(0, 40)}"`;
  if (document.documentElement.scrollWidth > innerWidth) found.push(`${document.documentElement.scrollWidth - innerWidth}px too wide`);
  if (document.querySelectorAll('h1').length !== 1) found.push(`${document.querySelectorAll('h1').length} main headings`);
  for (const node of document.querySelectorAll<HTMLElement>('button, a[href], input:not([type=file], [type=range]), textarea')) {
    if (!shown(node)) continue;
    const labels = [...((node as HTMLInputElement).labels ?? [])].map((label) => label.textContent).join('');
    if (!`${node.getAttribute('aria-label') ?? ''}${node.textContent ?? ''}${labels}${node.title}`.trim() && !node.getAttribute('aria-labelledby')) found.push(`no name: ${node.outerHTML.slice(0, 90)}`);
    const { width, height } = node.getBoundingClientRect();
    if (node.matches('button, a') && getComputedStyle(node).display !== 'inline' && Math.min(width, height) < 40 && width) found.push(`${Math.round(width)}×${Math.round(height)}: ${describe(node)}`);
    if (node.matches('textarea') && node.scrollHeight > node.clientHeight + 1) found.push(`cut off: ${(node as HTMLTextAreaElement).value || (node as HTMLTextAreaElement).placeholder}`);
  }
  return found;
});

test('every screen fits, with controls that can be named and tapped', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('Which language are you learning?')).toBeVisible();
  expect(await faults(page), 'welcome').toEqual([]);
  await restore(page, firstRelease());
  await expect(page.getByText(/^Restored\./)).toBeVisible();
  await page.goto('/#/sample');
  await expect(page.getByLabel('Lesson name')).toBeVisible();
  for (const at of ['', 'new', 'library', 'settings', 'lesson/kitchen', 'lesson/trip', ...['table', 'record', 'check', 'review', 'quiz', 'compare', 'listen'].map((name) => `lesson/sample-table/${name}`), 'lesson/nowhere']) {
    await page.goto(`/#/${at}`);
    await expect(page.locator('h1')).toBeAttached();
    await expect.poll(() => faults(page), { message: at || 'home' }).toEqual([]);
    // What a button opens has a margin on every side as well.
    for (const opener of await page.locator('[aria-haspopup="menu"]').filter({ visible: true }).all()) {
      await opener.click();
      await expect.poll(() => page.getByRole('menu').evaluate((menu) => {
        const { left, top, right, bottom } = menu.getBoundingClientRect();
        return Math.min(left, top, innerWidth - right, innerHeight - bottom);
      }), { message: `a menu in ${at || 'home'}` }).toBeGreaterThan(11);
      await page.keyboard.press('Escape');
    }
  }
});

test('text at one and a half times its size still fits its controls', async ({ page, context }, { project }) => {
  test.skip(project.name === 'webkit', 'Only Chrome can be told what size someone chose.');
  const chrome = await context.newCDPSession(page);
  await chrome.send('Page.enable');
  await chrome.send('Page.setFontSizes', { fontSizes: { standard: 24, fixed: 20 } });
  /** Labels that stick out of their own control, and would run into the next one. */
  const spilling = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('button:not(.disc), a[href], fieldset label')].flatMap((node) => {
    if (!node.checkVisibility() || getComputedStyle(node).display === 'inline') return [];
    const box = node.getBoundingClientRect();
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const out: string[] = [];
    while (walker.nextNode()) {
      const text = walker.currentNode as Text;
      if (!text.data.trim() || getComputedStyle(text.parentElement!).clipPath !== 'none') continue; // nothing, or only read out
      const words = document.createRange();
      words.selectNodeContents(text);
      const { left, right } = words.getBoundingClientRect();
      if (left < box.left - 1 || right > box.right + 1) out.push(`${text.data.trim()}: ${Math.round(right - left)} in ${Math.round(box.width)}`);
    }
    return out;
  }));
  await page.goto('/#/sample');
  await expect(page.getByLabel('Lesson name')).toBeVisible();
  expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBeGreaterThan(24);
  for (const at of ['', 'library', 'settings', 'lesson/sample-table', ...['table', 'record', 'check', 'review', 'quiz', 'compare', 'listen'].map((name) => `lesson/sample-table/${name}`)]) {
    await page.goto(`/#/${at}`);
    await expect(page.locator('h1')).toBeAttached();
    await expect.poll(spilling, { message: at || 'home' }).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), at || 'home').toBeLessThanOrEqual(0);
  }
});

test('screens still change when the browser refuses to change its history', async ({ page }) => {
  const lesson = page.getByLabel('Lesson name');
  await page.goto('/#/sample');
  await expect(lesson).toHaveValue('On the table');
  // WebKit throws after a hundred times in ten seconds. The others are made to.
  await page.evaluate(() => {
    try {
      for (let i = 0; i < 101; i++) history.replaceState(history.state, '');
    } catch {
      return;
    }
    History.prototype.replaceState = History.prototype.pushState = () => { throw new DOMException('', 'SecurityError'); };
  });
  await page.goto('/#/lesson/sample-animals');
  await expect(lesson).toHaveValue('Six animals');

  await page.goto('/#/library');
  await page.getByRole('searchbox').pressSequentially('gelas');
  await expect(page).toHaveURL(/#\/library\?q=gelas$/);
  await expect(page.getByRole('button', { name: /^Open/ })).toHaveCount(1);
  await expect(page.getByRole('searchbox')).toBeFocused();

  // Back leads to the lessons, whatever was open before this one.
  await page.goto('/#/lesson/sample-table');
  await page.goto('/#/');
  await page.goBack();
  await expect(lesson).toHaveValue('On the table');
  await button(page, 'Back to lessons').click();
  await expect(page.getByRole('heading', { name: 'Lessons' })).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
  await page.getByRole('link', { name: 'On the table', exact: true }).click();
  await expect(lesson).toHaveValue('On the table');
  await signOut(page);
  await expect(page).toHaveURL(/#\/$/);
});

test.describe('with motion', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('screens, pictures and sheets arrive where they should', async ({ page }) => {
    await page.goto('/#/sample');
    await button(page, 'Back to lessons').click();
    await page.getByRole('link', { name: 'On the table', exact: true }).click();
    await activity(page, 'Table').click();
    await button(page, 'Add the next one').click();
    await expect(tiles(page)).toHaveCount(3);
    // It ends up in its own place, at the size of the others.
    await expect.poll(async () => {
      const boxes = await tiles(page).evaluateAll((all) => all.map((tile) => tile.getBoundingClientRect()).map(({ left, top, width }) => [Math.round(left), Math.round(top), Math.round(width)]));
      return new Set(boxes.map(([, , width]) => width)).size === 1 && new Set(boxes.map(([left, top]) => `${left},${top}`)).size === 3;
    }).toBe(true);
    await button(page, 'Close').click();
    await button(page, 'Open Glass').click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByLabel('What the speaker says')).toHaveValue('gelas');
    await expect(sheet.getByRole('heading', { name: '2 of 6' })).toBeFocused(); // not a button, which would look picked
    await button(sheet, 'Next').click();
    await expect(sheet.getByLabel('What the speaker says')).toHaveValue('sendok');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Lessons' })).toBeVisible();
    // Nothing is left running, or named for a transition that's over.
    await expect.poll(() => page.evaluate(() => document.querySelectorAll('[style*="view-transition-name"]:not([style*="view-transition-name: none"])').length)).toBe(0);
  });

  test.describe('held partway', () => {
    // Every sample picture is one flat colour here, so any other colour in its middle was added on the way.
    test.use({ serviceWorkers: 'block' });
    const COLOUR = [150, 110, 90];

    test('a picture keeps its colours while it travels', async ({ page, context }, { project }) => {
      test.slow(project.name === 'webkit', 'It takes 24 screenshots, and each can take WebKit over a second on a busy machine.');
      const reader = await context.newPage();
      const flat = await reader.evaluate((colour) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 30 });
        const context = canvas.getContext('2d')!;
        context.fillStyle = colour;
        context.fillRect(0, 0, 40, 30);
        return canvas.toDataURL('image/png').split(',')[1]!;
      }, `rgb(${COLOUR.join()})`);
      await page.addInitScript((png) => {
        // From memory, as a slow machine may take longer over a request than a screen waits for its pictures.
        const bytes = Uint8Array.from(atob(png), (letter) => letter.charCodeAt(0));
        const { fetch } = window;
        window.fetch = async (...asked) => (/\/table\/\w+\.jpg$/.test(String(asked[0])) ? new Response(bytes, { headers: { 'content-type': 'image/png' } }) : fetch(...asked));
        const start = document.startViewTransition.bind(document);
        document.startViewTransition = ((change: () => Promise<void>) => {
          const transition = start(async () => {
            // However busy the machine is, no time passes until every picture is in.
            const now = performance.now();
            performance.now = () => now;
            try {
              await change();
            } finally {
              delete (performance as Partial<Performance>).now;
            }
          });
          const { dataset } = document.documentElement;
          dataset.changing = '';
          void transition.ready.then(() => {
            for (const animation of moving()) animation.pause();
            dataset.held = '';
          });
          void transition.finished.then(() => {
            delete dataset.changing;
            delete dataset.held;
          });
          return transition;
        }) as typeof document.startViewTransition;
        const moving = () => document.getAnimations().filter((animation) => (animation.effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition'));
        Object.assign(window, { moving });
      }, flat);

      /** How far the middle of any travelling picture strays from its own colour, in the frame at this time. */
      const strays = async (time: number) => {
        const middles = await page.evaluate(async (at) => {
          const moving = (window as unknown as { moving: () => Animation[] }).moving();
          for (const animation of moving) animation.currentTime = at;
          await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
          const names = new Set(moving.flatMap((animation) => /::view-transition-group\((item-[^)]+)\)/.exec((animation.effect as KeyframeEffect).pseudoElement!)?.[1] ?? []));
          return [...names].map((name) => {
            const { transform, width, height } = getComputedStyle(document.documentElement, `::view-transition-group(${name})`);
            const { x, y } = new DOMMatrix(transform).transformPoint(new DOMPoint(parseFloat(width) / 2, parseFloat(height) / 2));
            return { blend: getComputedStyle(document.documentElement, `::view-transition-new(${name})`).mixBlendMode, x: x / innerWidth, y: y / innerHeight };
          }).filter(({ x, y }) => x > 0 && x < 1 && y > 0 && y < 1);
        }, time);
        expect(middles.length, 'pictures travelling').toBeGreaterThan(0);
        // WebKit's screenshots leave out light that's added, though its screen doesn't.
        expect.soft(middles.filter(({ blend }) => blend !== 'normal'), 'pictures added to themselves').toEqual([]);
        // Everything else stays covered too. With both screens see-through, all of it turns pale.
        expect.soft(await page.evaluate(() => getComputedStyle(document.documentElement, '::view-transition-old(root)').opacity), 'the old screen').toBe('1');
        const shot = (await page.screenshot({ scale: 'css' })).toString('base64');
        return reader.evaluate(async ([png, points, colour]) => {
          const image = new Image();
          image.src = `data:image/png;base64,${png}`;
          await image.decode();
          const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          return Math.max(...points.map(({ x, y }) => {
            const pixel = context.getImageData(Math.floor(x * image.width), Math.floor(y * image.height), 1, 1).data;
            return Math.max(...colour.map((level, channel) => Math.abs(pixel[channel]! - level)));
          }));
        }, [shot, middles, COLOUR] as const);
      };
      const finish = () => expect.poll(() => page.evaluate(() => {
        (window as unknown as { moving: () => Animation[] }).moving().forEach((animation) => animation.finish());
        return 'changing' in document.documentElement.dataset;
      })).toBe(false);
      const held = async (change: () => Promise<unknown>, what: string) => {
        // Its pictures have to be in first, or they'd be fading in when they leave.
        await expect.poll(() => page.evaluate(() => !document.querySelector('[data-keep] [data-loading]') && [...document.querySelectorAll<HTMLImageElement>('[data-keep] img')].every((image) => image.complete && image.getAnimations().every(({ playState }) => playState !== 'running')))).toBe(true);
        await change();
        await expect(page.locator('html[data-held]')).toBeAttached();
        for (const time of [0, 60, 120, 200, 320, 400]) expect.soft(await strays(time), `${what}, ${time} ms in`).toBeLessThanOrEqual(6);
        await finish();
      };

      await page.goto('/#/sample');
      await expect(page.getByLabel('Lesson name')).toBeVisible();
      await finish();
      await expect(page.locator('[data-keep] img').first()).toBeAttached();
      const go = (to: string) => () => page.evaluate((hash) => (location.hash = hash), to);
      // A phone's lesson has its pictures further down, so nothing travels to or from it.
      if (project.name === 'phone') {
        await page.goto('/#/library');
        await expect(page.getByRole('searchbox')).toBeVisible();
        await expect(page.locator('[data-keep] img').first()).toBeAttached();
        await finish();
      } else {
        await held(go('#/'), 'back to lessons');
        await held(go('#/lesson/sample-table'), 'into a lesson');
      }
      await held(go('#/lesson/sample-table/compare'), 'into an activity');
      await held(go('#/lesson/sample-table/table'), 'on to another');
    });
  });

  test('stay still for anyone who asked for less of it', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/sample');
    await activity(page, 'Table').click();
    await button(page, 'Add the next one').click();
    await expect(tiles(page)).toHaveCount(3);
    expect(await page.evaluate(() => document.getAnimations().filter((animation) => Number(animation.effect?.getComputedTiming().duration) > 20).length)).toBe(0);
  });
});
