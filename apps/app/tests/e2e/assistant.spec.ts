import { randomUUID } from 'node:crypto';
import type { BrowserContext, Page, Route } from '@playwright/test';
import { guide, providers } from '../../../../packages/connection-guide/copy';
import { ANA } from './accounts';
import { button, expect, fitsWidth, newLesson, paste, signIn, signOut, test as base } from './helpers';

const DAY = 86_400_000;
const REQUEST = 'a1'.repeat(32);
const CALLBACK = 'https://chat.example.com';
interface Entry { cue: string; expression: string; note: string }
interface Draft { id: string; title: string; language: string; level: 'words' | 'routines'; entries: Entry[]; createdAt: number; expiresAt: number }

const entry = (cue: string, expression = '', note = ''): Entry => ({ cue, expression, note });
const suggest = (extra: Partial<Draft> = {}): Draft => ({
  id: randomUUID(), title: 'At the market', language: 'Test language', level: 'words', createdAt: Date.now() - DAY, expiresAt: Date.now() + 6 * DAY,
  entries: [entry('How much is it?', 'Kiasi gani?', 'Said while pointing.'), entry('That’s too much'), entry('Two of these', 'Mbili hizi')], ...extra,
});

interface Client { client: string; redirectOrigin: string }

/** Where apps leave their drafts and ask to be connected, by the rules of `apps/api`. */
class Assistant {
  asked: string[] = [];
  drafts: Draft[] = [];
  done = new Set<string>();
  apps: (Client & { id: string; createdAt: number })[] = [{ id: randomUUID(), client: 'Chat Example', redirectOrigin: CALLBACK, createdAt: Date.now() - 3 * DAY }];
  request: Client | null = { client: 'Chat Example', redirectOrigin: CALLBACK };
  callback = `${CALLBACK}/callback`;
  decision: { allow: boolean; libraryAccess?: boolean } | undefined;
  /** The status it answers with instead, by what was asked. */
  refuses: Record<string, number> = {};
  /** What it never answers. */
  stalls = new Set<string>();
  /** It did what it was asked, and the answer got lost. */
  loses = '';

  static async in(context: BrowserContext) {
    const assistant = new Assistant();
    await context.route(/\/api\/(connections|drafts)(\/|$)/, (route) => assistant.#answer(route).catch(() => {}));
    await context.route(`${CALLBACK}/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<title>Back in the chat</title><h1>Back in the chat</h1>' }));
    return assistant;
  }

  async #answer(route: Route) {
    const request = route.request();
    const post = request.method() === 'POST';
    const [kind, id = '', act = ''] = new URL(request.url()).pathname.split('/').slice(2);
    const what = [kind, act && !post && id === 'requests' ? 'request' : id === 'requests' ? 'decide' : act || (id ? 'one' : 'all')].join(' ');
    this.asked.push(what);
    const say = (status: number, json: object) => route.fulfill({ status, json, headers: { 'Cache-Control': 'no-store' } });
    if (request.headers()['x-glean-account'] !== ANA.id) return say(403, { error: 'forbidden' });
    if (this.stalls.has(what)) return;
    if (this.refuses[what] === 0) return route.abort('internetdisconnected');
    if (this.refuses[what]) return say(this.refuses[what], { error: 'refused' });
    if (what === 'connections all') return say(200, { connections: this.apps });
    if (what === 'connections request') return this.request ? say(200, this.request) : say(404, { error: 'not_found' });
    if (what === 'connections decide') {
      const { allow, libraryAccess } = request.postDataJSON() as { allow: boolean; libraryAccess?: boolean };
      if (!this.request) return say(404, { error: 'not_found' });
      // A yes has to say what to. One from before apps had the library doesn't.
      if (allow && libraryAccess !== true) return say(400, { error: 'invalid_request' });
      this.decision = { allow, libraryAccess };
      this.request = null;
      return say(200, { redirect: `${this.callback}?${allow ? 'code=secret' : 'error=access_denied'}` });
    }
    if (what === 'connections revoke') {
      this.apps = this.apps.filter((app) => app.id !== id);
      return say(200, { ok: true });
    }
    const waiting = this.drafts.filter((draft) => !this.done.has(draft.id));
    if (what === 'drafts all') return say(200, { drafts: waiting.map(({ entries, ...draft }) => ({ ...draft, count: entries.length })) });
    if (what === 'drafts one') return this.done.has(id) ? say(200, { draft: null }) : waiting.some((draft) => draft.id === id) ? say(200, { draft: waiting.find((draft) => draft.id === id) }) : say(404, { error: 'not_found' });
    if (what === 'drafts finish') this.done.add(id);
    if (what === 'drafts discard') this.drafts = this.drafts.filter((draft) => draft.id !== id);
    if (this.loses === what) return route.abort('connectionreset');
    return say(200, { ok: true });
  }
}

const test = base.extend<{ assistant: Assistant }>({
  assistant: [async ({ context }, use) => use(await Assistant.in(context)), { auto: true }],
});

const title = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const cue = (page: Page, n: number) => page.getByLabel(`Your reminder, ${n}`, { exact: true });
const said = (page: Page, n: number) => page.getByLabel(`What they say, ${n}`, { exact: true });
const add = (page: Page) => button(page, 'Add lesson');
const fold = (page: Page, name: string) => page.locator('summary').filter({ hasText: name });
const lessonName = (page: Page) => page.getByLabel('Lesson name');
/** Nothing too small to tap, and one main heading. */
const small = (page: Page) => page.evaluate(() => [
  ...[...document.querySelectorAll('h1')].slice(1).map(() => 'another h1'),
  ...[...document.querySelectorAll<HTMLElement>('main :is(button, summary, a[href]), .bar button')].filter((node) => node.checkVisibility() && Math.min(node.offsetWidth, node.offsetHeight) < 40).map((node) => node.outerHTML.slice(0, 90)),
]);

test('settings lead to the address to copy, the drafts that wait and the apps that send them', async ({ page, assistant }) => {
  assistant.apps.push({ id: randomUUID(), client: '\u202e<b>Glean</b>\u0000 support', redirectOrigin: 'http://127.0.0.1:41999', createdAt: Date.now() });
  assistant.drafts.push(suggest());
  // The clipboard belongs to whoever is running this.
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void ((window as unknown as { copied: string }).copied = text) } }));
  await page.goto('/#/settings');
  await page.getByRole('link', { name: 'Connections and drafts' }).click();
  await expect(title(page, 'Connected apps')).toBeFocused();
  const address = await page.evaluate(() => `${location.origin}/api/mcp`);
  await expect(page.getByText(address, { exact: true })).toBeVisible();
  await button(page, 'Copy address').click();
  await expect(button(page, 'Copied')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(address);
  // One prompt to start with, and three more to open.
  await expect(button(page, 'Copy prompt')).toHaveCount(1);
  for (const what of ['Make a lesson', 'Practice', 'Build your own']) await fold(page, what).click();
  await expect(button(page, 'Copy prompt')).toHaveCount(4);
  for (const { name } of providers) await fold(page, name).click();
  // Whatever an app calls itself is only text.
  await expect(page.getByText('<b>Glean</b> support', { exact: true }).first()).toBeVisible();
  // Two connections of one app are told apart by when they were made.
  await expect(page.getByText(/^Connected .+\d:\d\d/)).toHaveCount(2);
  await expect(page.getByText('If an app stops working, remove Glean from that app and add it again.')).toBeVisible();
  await fitsWidth(page);
  expect(await small(page)).toEqual([]);

  await button(page, 'Disconnect Chat Example').click();
  await expect(page.getByRole('dialog')).toContainText('This closes one connection. Other connections stay active. Disconnecting won’t undo changes or remove downloaded files.');
  await button(page.getByRole('dialog'), 'Stay connected').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(assistant.apps).toHaveLength(2);
  await button(page, 'Disconnect Chat Example').click();
  assistant.refuses = { 'connections revoke': 503 };
  await button(page.getByRole('dialog'), 'Disconnect').click();
  await expect(page.getByRole('alert')).toHaveText('We couldn’t confirm the disconnect. Try again.');
  assistant.refuses = {};
  await button(page.getByRole('dialog'), 'Disconnect').click();
  await expect(page.getByText('Connection removed.')).toBeVisible();
  await expect(page.getByText(CALLBACK)).toHaveCount(0);
  await expect(page.getByText('http://127.0.0.1:41999')).toBeVisible();
  expect(assistant.apps).toHaveLength(1);

  await page.getByRole('link', { name: 'Review draft' }).click();
  await expect(title(page, 'Review draft')).toBeVisible();
  await button(page, 'Back to connected apps').click();
  await expect(title(page, 'Lesson drafts')).toBeVisible();
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(title(page, 'Settings')).toBeVisible();
});

test('a list that can’t be loaded says so, and the other one still shows', async ({ page, assistant }) => {
  assistant.refuses = { 'drafts all': 503 };
  await page.goto('/#/connections');
  await expect(page.getByRole('alert')).toHaveText('We couldn’t load your drafts.');
  await expect(page.getByText(CALLBACK)).toBeVisible();
  assistant.refuses = {};
  await button(page, 'Try again').click();
  await expect(page.getByText('No drafts to review.')).toBeVisible();
});

test('settings open the steps for one app, which can be browsed by keyboard and copied from', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByText(guide.settingsIntro)).toBeVisible();
  for (const { name, steps, link } of providers) {
    await page.getByRole('list', { name: guide.setupHeading }).getByRole('link', { name, exact: true }).click();
    await expect(title(page, 'Connected apps')).toBeFocused();
    // Only the one that was asked for is open.
    await expect(page.locator('details[open]')).toHaveCount(1);
    await expect(page.locator('details[open] summary')).toBeInViewport();
    await expect(page.locator('details[open] ol > li')).toHaveText([...steps]);
    const out = page.locator('details[open] a');
    if (link) {
      await expect(out).toHaveText(link.label);
      await expect(out).toHaveAttribute('href', link.href);
      await expect(out).toHaveAttribute('target', '_blank');
      await expect(out).toHaveAttribute('rel', 'noopener');
    } else await expect(out).toHaveCount(0);
    await fitsWidth(page);
    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await expect(title(page, 'Settings')).toBeVisible();
  }

  await page.goto('/#/connections');
  await expect(page.locator('details[open]')).toHaveCount(0);
  await expect(page.getByText(guide.permissions)).toBeVisible();
  await expect(page.getByText(guide.sync)).toBeVisible();
  const [first, second] = [fold(page, providers[0].name), fold(page, providers[1].name)];
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(providers[0].steps[0])).toBeVisible();
  await second.focus();
  await page.keyboard.press('Space');
  // Opening another never closes the first, so nothing jumps from under a finger.
  await expect(page.locator('details[open]')).toHaveCount(2);
  await page.keyboard.press('Space');
  await expect(page.locator('details[open]')).toHaveCount(1);
  await expect(second).toBeFocused();
});

test('someone without a library can start by connecting an app', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByLabel('Which language are you learning?')).toBeVisible();
  await fitsWidth(page);
  await page.getByRole('link', { name: guide.footerLink }).click();
  await expect(title(page, 'Connected apps')).toBeFocused();
  await expect(button(page, guide.copyAddress)).toBeVisible();
});

test('steps picked in settings are clear of the bar at the bottom, with the address still in view', async ({ page }) => {
  await page.goto('/#/sample');
  await expect(lessonName(page)).toBeVisible();
  for (const { name } of providers) {
    await page.goto('/#/settings');
    await page.getByRole('list', { name: guide.setupHeading }).getByRole('link', { name, exact: true }).click();
    await expect(title(page, 'Connected apps')).toBeFocused();
    await expect(button(page, guide.copyAddress)).toBeInViewport({ ratio: 1 });
    // The first step can be read, not just the name.
    await expect.poll(() => page.locator('details[open] ol > li').first().evaluate((step) => {
      const { left, bottom } = step.getBoundingClientRect();
      return step.contains(document.elementFromPoint(left + 20, bottom - 4));
    })).toBe(true);
  }
});

for (const [how, act] of [
  ['stall', (assistant: Assistant) => ['connections all', 'drafts all'].forEach((what) => assistant.stalls.add(what))],
  ['fail', (assistant: Assistant) => (assistant.refuses = { 'connections all': 0, 'drafts all': 0 })],
] as const) {
  test(`setting up doesn’t wait for lists that ${how}`, async ({ page, assistant }) => {
    act(assistant);
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void ((window as unknown as { copied: string }).copied = text) } }));
    await page.goto('/#/connections?app=t3');
    await expect(page.getByText(providers[1].steps[0])).toBeVisible();
    await button(page, guide.copyPrompt).click();
    expect(await page.evaluate(() => (window as unknown as { copied: string }).copied)).toBe(guide.tryPrompt);
    if (how === 'fail') await expect(page.getByRole('alert')).toHaveText(['We couldn’t load your drafts.', 'We couldn’t load your apps.']);
    else await expect(page.getByText('Loading…')).toHaveCount(2);
  });
}

test('a list that stalls doesn’t hold up the other, and a waiting draft moves nothing', async ({ page, assistant }) => {
  assistant.stalls.add('connections all').add('drafts all');
  assistant.drafts.push(suggest());
  await page.goto('/#/connections');
  const address = page.getByText(guide.addressLabel, { exact: true });
  await expect(address).toBeVisible();
  const before = await address.boundingBox();
  assistant.stalls.delete('drafts all');
  await page.reload();
  await button(page, 'Lesson drafts 1').click();
  await expect(title(page, 'Lesson drafts')).toBeFocused();
  await expect(title(page, 'Lesson drafts')).toBeInViewport();
  await expect(page.getByRole('link', { name: 'Review draft' })).toBeVisible();
  await expect(page.getByText('Loading…')).toHaveCount(1);
  await page.evaluate(() => scrollTo(0, 0));
  expect(await address.boundingBox()).toEqual(before);
});

test('where copying isn’t allowed, the address is selected instead', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('No')) } }));
  await page.goto('/#/connections');
  await button(page, guide.copyAddress).click();
  await expect(page.getByText(guide.copyFailed)).toBeVisible();
  expect(await page.evaluate(() => getSelection()?.toString().trim())).toBe(await page.evaluate(() => `${location.origin}/api/mcp`));
  await fitsWidth(page);
});

for (const [choice, allowed] of [['Allow full access', true], ['Cancel', false]] as const) {
  test(`${choice} sends that answer, and only to the address that was shown`, async ({ page, assistant }) => {
    await page.goto(`/#/connect/${REQUEST}`);
    await expect(title(page, 'Connect Chat Example to Glean?')).toBeFocused();
    await expect(page.getByText(CALLBACK, { exact: true })).toBeVisible();
    await expect(page.getByText(ANA.email, { exact: true })).toBeVisible();
    await expect(page.getByText('This app will have full access to your synced library.')).toBeVisible();
    await expect(page.locator('main').getByRole('listitem')).toHaveText([
      'Read and download everything, including photos and recordings',
      'Create, edit and delete lessons, and add recordings',
      'Run practice and save your results',
      'Send lesson drafts for you to review',
    ]);
    await fitsWidth(page);
    expect(assistant.decision).toBeUndefined();
    await button(page, choice).click();
    await expect(title(page, 'Back in the chat')).toBeVisible();
    expect(new URL(page.url()).search).toBe(allowed ? '?code=secret' : '?error=access_denied');
    expect(assistant.decision).toEqual(allowed ? { allow: true, libraryAccess: true } : { allow: false });
  });
}

test('a request the server won’t take has to be made again', async ({ page, assistant }) => {
  assistant.refuses = { 'connections decide': 400 };
  await page.goto(`/#/connect/${REQUEST}`);
  await button(page, 'Allow full access').click();
  await expect(title(page, 'This request has expired')).toBeVisible();
  await expect(page.getByText('Start again in the app you want to connect.')).toBeVisible();
  expect(assistant.decision).toBeUndefined();
});

test('an answer never goes to another address, and a used request can’t be answered again', async ({ page, assistant }) => {
  assistant.callback = 'https://chat.example.com.elsewhere.example/callback';
  await page.goto(`/#/connect/${REQUEST}`);
  await button(page, 'Allow full access').click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/');
  await page.reload();
  await expect(title(page, 'This request has expired')).toBeVisible();
  await expect(button(page, 'Allow full access')).toHaveCount(0);
});

test.describe('from outside', () => {
  test.use({ person: null });

  test('signing in leads on to the request, with an empty library', async ({ page, accounts, assistant }) => {
    await page.goto(`/#/connect/${REQUEST}`);
    await expect(page.getByText('Sign in to connect your app.')).toBeVisible();
    expect(assistant.asked).toEqual([]);
    await signIn(page, accounts);
    await expect(title(page, 'Connect Chat Example to Glean?')).toBeVisible();
    await expect(page.getByText(ANA.email, { exact: true })).toBeVisible();
  });

  test('signing in leads on to connecting an app, with nothing in the library yet', async ({ page, accounts, assistant }) => {
    await page.goto('/#/connections?app=claude');
    await expect(page.getByText(`Sign in to ${guide.signInPurpose}.`)).toBeVisible();
    await fitsWidth(page);
    expect(assistant.asked).toEqual([]);
    await signIn(page, accounts);
    await expect(title(page, 'Connected apps')).toBeVisible();
    await expect(page.locator('details[open] summary')).toHaveText('Claude');
    await expect(button(page, guide.copyAddress)).toBeVisible();
    await expect(page.getByText(CALLBACK)).toBeVisible();
  });

  test('signing in leads on to a draft, which becomes the first lesson', async ({ page, accounts, assistant }) => {
    const draft = suggest();
    assistant.drafts.push(draft);
    await page.goto(`/#/draft/${draft.id}`);
    await expect(page.getByText('Sign in to review your draft.')).toBeVisible();
    await signIn(page, accounts);
    await expect(title(page, 'Review draft')).toBeFocused();
    await expect(page.getByLabel('Language', { exact: true })).toHaveValue('Test language');
    await fitsWidth(page);
    expect(await small(page)).toEqual([]);
    expect(assistant.done.size).toBe(0);
    await add(page).click();
    await expect(lessonName(page)).toHaveValue('At the market');
    await expect(page.getByText('Words in Test language')).toBeVisible();
    // One that only has a reminder is there to be recorded.
    await expect(page.getByText('That’s too much')).toBeVisible();
    expect(assistant.done).toEqual(new Set([draft.id]));

    // The link in the chat still works.
    await page.goto(`/#/draft/${draft.id}`);
    await expect(title(page, 'You’ve already added this lesson').last()).toBeVisible();
    await page.getByRole('link', { name: 'Open lesson' }).click();
    await expect(lessonName(page)).toHaveValue('At the market');
    await page.goto('/#/settings');
    await expect(page.getByText('1 lesson, 3 items')).toBeVisible();
  });
});

test('everything can be changed, left out or put in order first', async ({ page, assistant }) => {
  const draft = suggest({ level: 'routines', title: 'Tea', entries: [entry('Pour it'), entry('Heat the water', 'Chemsha maji'), entry('Drink', 'Kunywa'), entry('Sing')] });
  assistant.drafts.push(draft);
  await page.goto(`/#/draft/${draft.id}`);
  await page.getByLabel('Lesson title').fill('Making tea');
  await page.getByLabel('Language', { exact: true }).fill('Another language');
  await button(page, 'Move Heat the water up').click();
  await expect(cue(page, 1)).toHaveValue('Heat the water');
  await expect(button(page, 'Move Heat the water up')).toBeDisabled();
  await said(page, 2).fill('Mimina');
  await button(page, 'Add a note to Pour it').click();
  await page.getByLabel('Note, 2').fill('Slowly');
  await button(page, 'Leave out Sing').click();
  await expect(button(page, 'Keep Sing')).toBeFocused();
  await expect(title(page, '3 of 4 items')).toBeVisible();

  // Looking something up in the chat can cost a tablet this tab, but not the changes.
  await page.reload();
  await expect(title(page, '3 of 4 items')).toBeVisible();
  await expect(page.getByLabel('Lesson title')).toHaveValue('Making tea');
  await expect(said(page, 2)).toHaveValue('Mimina');

  await cue(page, 3).fill('');
  await add(page).click();
  await expect(page.getByText('Add a reminder, or leave this item out.')).toBeVisible();
  await expect(cue(page, 3)).toBeFocused();
  expect(assistant.asked).not.toContain('drafts claim');
  await cue(page, 3).fill('Drink it');
  await add(page).click();
  await expect(lessonName(page)).toHaveValue('Making tea');
  await expect(page.getByText('Routine')).not.toHaveCount(0);
  const steps = await page.locator('main').innerText();
  expect(steps.indexOf('Heat the water')).toBeLessThan(steps.indexOf('Pour it'));
  expect(steps).toContain('Drink it');
  expect(steps).not.toContain('Sing');
  await expect.poll(() => page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain('glean-review');
});

test('repeats are only looked for in the chosen language, and can be skipped', async ({ page, assistant }) => {
  await newLesson(page);
  await paste(page, 'how much is it?\tKitu kingine\nBread\tMkate');
  const draft = suggest({ entries: [...suggest().entries, entry('Loaf', 'mkate'), entry('Two of these')] });
  assistant.drafts.push(draft);
  await page.goto(`/#/draft/${draft.id}`);
  await expect(button(page, 'Language: Test language')).toBeVisible();
  await expect(page.getByText('Possible repeat')).toHaveCount(3);
  await button(page, 'Language: Test language').click();
  await page.getByRole('menuitemradio', { name: 'New language' }).click();
  await page.getByRole('textbox', { name: 'New language' }).fill('Another language');
  await expect(page.getByText('Possible repeat')).toHaveCount(1); // the one said twice in the draft
  // Typing the name of one that's there means that one.
  await page.getByRole('textbox', { name: 'New language' }).fill(' test LANGUAGE ');
  await expect(page.getByText('Possible repeat')).toHaveCount(3);
  await button(page, 'Skip repeats 3').click();
  await expect(title(page, '2 of 5 items')).toBeVisible();
  await expect(page.getByText('Possible repeat')).toHaveCount(0);
  for (const name of ['Leave out That’s too much', 'Leave out Two of these']) await button(page, name).click();
  await expect(page.getByText('Keep at least one item.')).toBeVisible();
  await expect(add(page)).toBeDisabled();
  await button(page, 'Keep That’s too much').click();
  await add(page).click();
  await expect(lessonName(page)).toHaveValue('At the market');
  await expect(title(page, '1 word')).toBeVisible();
  await page.goto('/#/settings');
  await expect(page.getByLabel(/^Name of /)).toHaveCount(1);
});

test('a failed save keeps what was changed, and a lost answer doesn’t make a second lesson', async ({ page, assistant }) => {
  const draft = suggest();
  assistant.drafts.push(draft);
  await page.goto(`/#/draft/${draft.id}`);
  await page.getByLabel('Lesson title').fill('Market day');
  assistant.refuses = { 'drafts claim': 503 };
  await add(page).click();
  await expect(page.getByText('We couldn’t add the lesson. Try again.')).toBeVisible();
  assistant.refuses = { 'drafts claim': 409 };
  await add(page).click();
  await expect(page.getByText('A save may still be in progress. Try again in 90 seconds.')).toBeVisible();
  await expect(page.getByLabel('Lesson title')).toHaveValue('Market day');
  assistant.refuses = { 'drafts finish': 503 };
  await add(page).click();
  await expect(lessonName(page)).toHaveValue('Market day');
  expect(assistant.done.size).toBe(0);
  // It isn't offered again, and the server hears of it the next time.
  await page.goto('/#/connections');
  await expect(page.getByText('No drafts to review.')).toBeVisible();
  assistant.refuses = {};
  await page.goto(`/#/draft/${draft.id}`);
  await expect(page.getByRole('link', { name: 'Open lesson' })).toBeVisible();
  await expect.poll(() => assistant.done.size).toBe(1);
});

test('a draft can be discarded, and says when it’s gone, added elsewhere or out of reach', async ({ page, assistant }) => {
  const [draft, elsewhere] = [suggest(), suggest()];
  assistant.drafts.push(draft, elsewhere);
  assistant.done.add(elsewhere.id);
  assistant.refuses = { 'drafts one': 0 };
  await page.goto(`/#/draft/${draft.id}`);
  await expect(title(page, 'We couldn’t load this draft').last()).toBeVisible();
  assistant.refuses = {};
  await button(page, 'Try again').click();
  await button(page, 'Discard draft').click();
  await button(page.getByRole('dialog'), 'Keep draft').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(assistant.drafts).toHaveLength(2);
  await button(page, 'Discard draft').click();
  await button(page.getByRole('dialog'), 'Discard draft').click();
  await expect(page.getByText('No drafts to review.')).toBeVisible();
  expect(assistant.drafts).toEqual([elsewhere]);
  await page.goto(`/#/draft/${draft.id}`);
  await expect(title(page, 'This draft is no longer available').last()).toBeVisible();
  await page.goto(`/#/draft/${elsewhere.id}`);
  await expect(title(page, 'You’ve already added this lesson').last()).toBeVisible();
  await expect(page.getByText('check that sync is on in both places')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open lesson' })).toHaveCount(0);
});

test('discarding one that has already gone says that instead', async ({ page, assistant }) => {
  const draft = suggest();
  assistant.drafts.push(draft);
  await page.goto(`/#/draft/${draft.id}`);
  for (const [status, says] of [[409, 'A save may still be in progress. Try again in 90 seconds.'], [410, 'This draft is no longer available.']] as const) {
    assistant.refuses = { 'drafts discard': status };
    if (status === 409) await button(page, 'Discard draft').click();
    await button(page.getByRole('dialog'), 'Discard draft').click();
    await expect(page.getByText(says)).toBeVisible();
  }
  await expect(title(page, 'Connected apps')).toBeVisible();
});

test('a lesson never goes in with the sample, even in the same language', async ({ page, assistant }) => {
  await page.goto('/#/sample');
  await expect(lessonName(page)).toHaveValue('On the table');
  const draft = suggest({ language: 'Indonesian' });
  assistant.drafts.push(draft);
  await page.goto(`/#/draft/${draft.id}`);
  // There's nothing of their own to choose from, so there's only a name to give.
  await expect(page.getByLabel('Language', { exact: true })).toHaveValue('Indonesian');
  await add(page).click();
  await expect(lessonName(page)).toHaveValue('At the market');
  await page.goto('/#/settings');
  await expect(page.getByLabel('Name of Indonesian')).toHaveCount(2);
  await button(page, 'Remove it').click();
  await expect(page.getByLabel('Name of Indonesian')).toHaveCount(1);
  await expect(page.getByText('1 lesson, 3 items')).toBeVisible();
});

test('signing out leaves no half-reviewed draft in the tab', async ({ page, assistant }) => {
  const draft = suggest();
  assistant.drafts.push(draft);
  await page.goto(`/#/draft/${draft.id}`);
  await page.getByLabel('Lesson title').fill('Not for the next person');
  const kept = () => page.evaluate(() => JSON.stringify({ ...sessionStorage }));
  await expect.poll(kept).toContain('Not for the next person');
  await signOut(page);
  expect(await kept()).not.toContain('Not for the next person');
});

test('it all fits a narrow phone with larger text', async ({ page, context, assistant }, { project }) => {
  test.skip(project.name !== 'phone', 'Only Chrome can be told what size someone chose.');
  const draft = suggest({ level: 'routines', title: 'Everything someone might need to say at the market', language: 'A language with quite a long name' });
  assistant.drafts.push(draft);
  assistant.request = assistant.apps[0]!;
  await page.setViewportSize({ width: 320, height: 568 });
  const chrome = await context.newCDPSession(page);
  await chrome.send('Page.enable');
  await chrome.send('Page.setFontSizes', { fontSizes: { standard: 24, fixed: 20 } });
  for (const [at, name] of [['connections', 'Copy address'], [`connect/${REQUEST}`, 'Allow full access'], [`draft/${draft.id}`, 'Add lesson']] as const) {
    await page.goto(`/#/${at}`);
    await expect(button(page, name)).toBeVisible();
    if (at === 'connections') for (const summary of await page.locator('summary').all()) await summary.click();
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main :is(button, a, textarea, p, li, b, dd), .bar *')].filter((node) => {
      const { left, right, width } = node.getBoundingClientRect();
      return node.checkVisibility() && !node.closest('.hidden') && width > 0 && (left < -1 || right > innerWidth + 1 || (node.matches('textarea, button') && node.scrollHeight > node.clientHeight + 1));
    }).map((node) => node.outerHTML.slice(0, 120))), { message: at }).toEqual([]);
    await fitsWidth(page);
  }
});
