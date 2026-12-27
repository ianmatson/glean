import type { Page } from '@playwright/test';
import { ANA, BEN, storeOf } from './accounts';
import { activity, button, cutOff, expect, fakeMicrophone, newLesson, paste, recordingSeconds, signIn, signOut, test, tiles, usedBefore } from './helpers';

test.use({ person: null });

const email = (page: Page) => page.getByLabel('Your email');
const code = (page: Page) => page.getByLabel('Six-digit code');
const language = (page: Page) => page.getByLabel('Which language are you learning?');
const title = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const lesson = (page: Page, name: string) => page.getByRole('link', { name, exact: true });
const databases = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name!).sort());

async function rename(page: Page, name: string) {
  await page.getByLabel('Lesson name').fill(name);
  await page.getByLabel('Lesson name').press('Enter');
  await expect(page).toHaveTitle(`${name} · Glean`);
}

test('an email and the code sent to it are all it takes', async ({ page, accounts }) => {
  await page.goto('/');
  await expect(title(page, 'Learn a language from the people who speak it')).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await email(page).fill('ana@');
  await button(page, 'Continue').click();
  await expect(page.getByRole('alert')).toHaveText('That doesn’t look like a whole email address.');
  await email(page).fill('Ana@Example.org');
  await button(page, 'Continue').click();
  await expect(title(page, 'Check your email')).toBeVisible();
  await expect(page.getByText(/^New code in (1:00|0:5\d)$/)).toBeVisible();
  await expect(page.getByText(ANA.email)).toBeVisible();
  await expect(code(page)).toBeFocused(); // so a phone can offer the code as soon as it arrives
  await expect(code(page)).toHaveAttribute('autocomplete', 'one-time-code');
  const sent = accounts.inbox[0]!.code;
  await code(page).fill(`Your code is ${sent.slice(0, 3)} ${sent.slice(3)}.`);
  await expect(language(page)).toBeVisible();

  // The way in is no place to go back to, and nothing kept here says who came in.
  await page.goto('/#/settings');
  await expect(page.getByText(ANA.email)).toBeVisible();
  await page.goBack();
  await expect(language(page)).toBeVisible();
  const kept = await page.evaluate(async () => {
    const open = indexedDB.open('glean-device');
    await new Promise((done) => (open.onsuccess = done));
    const rows = open.result.transaction('device').objectStore('device').getAll();
    await new Promise((done) => (rows.onsuccess = done));
    open.result.close();
    return JSON.stringify([rows.result, { ...localStorage }, { ...sessionStorage }, document.cookie, history.state]);
  });
  expect(kept).toContain(ANA.id);
  expect(kept).not.toContain('example.org');
  expect(accounts.asked).toEqual(['session', `code ${ANA.email}`, `verify ${ANA.email}`]);
});

test('a link to the sample leads there once someone is in', async ({ page, accounts }) => {
  await page.goto('/#/sample/table');
  await expect(page.getByText('Sign in and the sample lesson opens')).toBeVisible();
  await signIn(page, accounts);
  await expect(tiles(page)).toHaveCount(2);
  await button(page, 'Close').click();
  await expect(page.getByLabel('Lesson name')).toHaveValue('On the table');

  // Having tried it is nothing to back up before signing out. A word of their own in it is.
  await activity(page, 'Quiz').click();
  await button(page, 'Picture 1').click();
  const reminder = page.getByRole('dialog').getByText('Never backed up');
  const leaving = async () => {
    await page.goto('/#/settings');
    await button(page, 'Sign out').click();
    await expect(title(page, 'Sign out?')).toBeVisible();
  };
  await leaving();
  await expect(reminder).toHaveCount(0);
  await button(page, 'Stay signed in').click();
  await page.goto('/#/sample');
  await paste(page, 'Plate');
  await leaving();
  await expect(reminder).toBeVisible();
});

test('wrong codes say so, and after five only a new one works', async ({ page, accounts }) => {
  accounts.cooldown = 1;
  await page.goto('/');
  await email(page).fill(ANA.email);
  await button(page, 'Continue').click();
  // The request to send the code may still be in flight when the click returns.
  const attempts = () => accounts.asked.filter((request) => request === `verify ${ANA.email}`).length;
  const guess = async (digits: string, says: string | RegExp) => {
    const before = attempts();
    await code(page).fill(digits);
    await expect.poll(attempts).toBe(before + 1);
    await expect(page.getByRole('alert')).toHaveText(says);
  };
  for (const digits of ['000001', '000002', '000003', '000004']) await guess(digits, 'That isn’t the code. Check the newest email and try again.');
  await guess('000005', /^That code has stopped working after five tries\./);
  await expect(button(page, 'Sign in')).toBeDisabled();
  await button(page, 'Send a new code').click();
  await expect(page.getByText('A new code is on its way.')).toBeVisible();
  const [old, fresh] = accounts.inbox.map((mail) => mail.code);
  await guess(old!, /^That isn’t the code/);
  await code(page).fill(fresh!);
  await expect(language(page)).toBeVisible();
});

test('the code step is still there after looking at the email, and going back corrects the address', async ({ page, context, accounts }) => {
  await page.goto('/');
  await email(page).fill('anna@example.org');
  await button(page, 'Continue').click();
  await expect(code(page)).toBeVisible();
  await page.reload(); // as a phone may, while its other apps need the room
  await expect(page.getByText('anna@example.org')).toBeVisible();
  await page.goBack();
  await expect(email(page)).toHaveValue('anna@example.org');
  await button(page, 'Continue').click(); // the code that's on its way is still good
  await expect(code(page)).toBeVisible();
  expect(accounts.inbox).toHaveLength(1);
  await button(page, 'Use a different email').click();
  await email(page).fill(ANA.email);
  await button(page, 'Continue').click();
  await expect(page.getByText(ANA.email)).toBeVisible();

  // Another tab doesn't know of it, but it works there as well.
  const other = await context.newPage();
  await page.close();
  await other.goto('/');
  await email(other).fill(ANA.email);
  await button(other, 'Continue').click();
  await expect(other.getByRole('alert')).toContainText('You can get another in');
  await button(other, 'Enter a code you already have').click();
  await expect(other.getByRole('status')).toHaveText('It only works in the browser where you asked for it.');
  await code(other).fill(accounts.inbox.at(-1)!.code);
  await expect(language(other)).toBeVisible();
});

test('an address is only kept for as long as its code works', async ({ page }) => {
  const kept = () => page.evaluate(() => JSON.stringify({ ...sessionStorage }));
  await page.clock.install();
  await page.goto('/');
  await email(page).fill(ANA.email);
  await button(page, 'Continue').click();
  await expect(code(page)).toBeVisible();
  expect(await kept()).toContain(ANA.email);
  await page.clock.fastForward('09:50');
  await page.reload();
  await expect(page.getByText(ANA.email)).toBeVisible();
  expect(await kept()).toContain(ANA.email);
  await page.clock.fastForward('00:11');
  await expect(page.getByRole('alert')).toHaveText('That code has run out. Send a new one.');
  expect(await kept()).not.toContain('example.org');
  await page.reload();
  await expect(email(page)).toHaveValue('');
  expect(await kept()).not.toContain('example.org');
});

test('too many codes are too many for a while, and the last one still works', async ({ page, accounts }) => {
  accounts.cooldown = 1;
  await page.goto('/');
  await email(page).fill(ANA.email);
  await button(page, 'Continue').click();
  await expect(code(page)).toBeVisible();
  accounts.full = 2400;
  await button(page, 'Send a new code').click();
  await expect(page.getByRole('alert')).toHaveText('Too many codes have been sent. The newest one still works.');
  await expect(page.getByText('New code in about 40 minutes')).toBeVisible();

  await button(page, 'Use a different email').click();
  await email(page).fill(BEN.email);
  await button(page, 'Continue').click();
  await expect(page.getByRole('alert')).toHaveText('Too many codes have been sent. You can get another in about 40 minutes.');
  await email(page).fill(ANA.email);
  await button(page, 'Continue').click();
  await code(page).fill(accounts.inbox[0]!.code);
  await expect(language(page)).toBeVisible();
});

test('each account has a library of its own', async ({ page, accounts }) => {
  accounts.cooldown = 0;
  await page.goto('/');
  await signIn(page, accounts);
  await newLesson(page);
  await rename(page, 'Kitchen');
  const address = page.url();
  await signOut(page);
  await expect(page.getByText('Kitchen')).toHaveCount(0);
  await page.goto(address);
  await expect(email(page)).toBeVisible();

  await signIn(page, accounts, BEN);
  await expect(language(page)).toBeVisible();
  await expect(page).toHaveTitle('Glean');
  await newLesson(page);
  await rename(page, 'Market');
  await page.goto(address);
  await expect(title(page, 'That lesson isn’t on this device')).toBeVisible();
  await signOut(page);

  await signIn(page, accounts);
  await expect(lesson(page, 'Kitchen')).toBeVisible();
  await expect(page.getByText('Market')).toHaveCount(0);
  expect(await databases(page)).toEqual([storeOf(ANA), storeOf(BEN), 'glean-device']);
});

test('signing out in one tab closes the others, and what was being typed is kept', async ({ page, context, accounts }) => {
  accounts.cooldown = 0;
  await page.goto('/');
  await signIn(page, accounts);
  await newLesson(page);
  await paste(page, 'Cup');
  const address = page.url();
  const other = await context.newPage();
  await other.goto(address);
  await button(other, 'Open Cup').click();
  await other.getByLabel('Note').fill('The blue one'); // and is still in the field
  await signOut(page);
  await expect(title(other, 'You’re signed out')).toBeVisible();
  await expect(other.getByText('Cup')).toHaveCount(0);

  await signIn(other, accounts);
  await expect(lesson(other, 'First words')).toBeVisible();
  await expect(lesson(page, 'First words')).toBeVisible(); // it's in as well, without being asked
  await page.goto(address);
  await button(page, 'Open Cup').click();
  await expect(page.getByLabel('Note')).toHaveValue('The blue one');
});

test('a recording is finished and kept before its tab closes', async ({ page, context, accounts }) => {
  accounts.cooldown = 0;
  await fakeMicrophone(page);
  await page.goto('/');
  await signIn(page, accounts);
  await newLesson(page);
  await paste(page, 'Cup');
  await activity(page, 'Record').click();
  const address = page.url();
  await button(page, 'Record').click();
  await expect(page.getByRole('timer')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/');
  await signOut(other);
  // Signing out in the other tab can take several seconds. This take must still be advancing.
  const atSignOut = await recordingSeconds(page);
  await expect.poll(() => recordingSeconds(page)).toBeGreaterThan(atSignOut);
  await button(page, 'Stop and keep').click();
  await expect(title(page, 'You’re signed out')).toBeVisible();
  await signIn(page, accounts);
  await page.goto(address);
  await expect(page.getByText('Take 1')).toBeVisible();
});

test('a session that has ended waits for a good moment, then leads back to the same place', async ({ page, accounts }) => {
  accounts.cooldown = 0;
  await page.goto('/');
  await signIn(page, accounts);
  await newLesson(page);
  await paste(page, 'Cup\nSpoon\nBowl');
  await activity(page, 'Table').click();
  await expect(tiles(page)).toHaveCount(2);
  accounts.person = null; // the server has let it go
  const before = accounts.asked.length;
  await page.evaluate(() => dispatchEvent(new Event('online'))); // back from a bad connection, it asks
  await expect.poll(() => accounts.asked.length).toBe(before + 1);
  await button(page, 'Add the next one').click(); // and nobody is sent away in the middle
  await expect(tiles(page)).toHaveCount(3);
  await button(page, 'Close').click();
  await expect(title(page, 'Sign in again')).toBeVisible();
  await expect(page.getByText('Cup')).toHaveCount(0);
  await signIn(page, accounts);
  await expect(page.getByLabel('Lesson name')).toHaveValue('First words');
  await expect(button(page, 'Open Cup')).toBeVisible();
});

test('work from before accounts belongs to whoever says it’s theirs', async ({ page, accounts }) => {
  accounts.cooldown = 0;
  await usedBefore(page);
  await page.goto('/');
  await expect(title(page, 'Your lessons are still here')).toBeVisible();
  await expect(page.getByText('Kitchen')).toHaveCount(0); // it doesn't say which

  await signIn(page, accounts, BEN);
  await expect(title(page, 'Are these lessons yours?')).toBeVisible();
  await expect(page.getByText('2 lessons with 3 recordings')).toBeVisible();
  await button(page, 'Leave for now').click();
  await expect(language(page)).toBeVisible();
  await signOut(page);

  await signIn(page, accounts);
  await button(page, 'Yes, add to my account').click();
  await lesson(page, 'Kitchen').click();
  await button(page, 'Open Cup').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('What the speaker says')).toHaveValue('kikombe');
  await button(sheet, 'Play Take 1').click();
  await expect(button(sheet, 'Stop Take 1')).toBeVisible();
  await button(sheet, 'Close').click();
  await signOut(page);

  // That's settled now, and nobody else is asked.
  await signIn(page, accounts, BEN);
  await expect(language(page)).toBeVisible();
  await page.goto('/#/settings');
  await expect(title(page, 'Account')).toBeVisible();
  await expect(title(page, 'Earlier work')).toHaveCount(0);
  expect(await databases(page)).toEqual(['glean', storeOf(BEN), 'glean-device']);
});

test('earlier work can join what has been made since', async ({ page, accounts }) => {
  await usedBefore(page);
  await page.goto('/');
  await signIn(page, accounts);
  await button(page, 'Leave for now').click();
  await expect(language(page)).toBeVisible();
  await newLesson(page);
  await paste(page, 'Ladle');
  // A language that has only been started, and a recording cut off on either side, are part of it.
  await page.goto('/#/');
  await button(page, 'Test language, change language').click();
  await page.getByRole('menuitem', { name: 'Add a language' }).click();
  await page.getByLabel('Name').fill('Another');
  await button(page, 'Add').click();
  await expect(button(page, 'Another, change language')).toBeVisible();
  await cutOff(page, 'glean', 'Cup', 3, Date.UTC(2026, 0, 5, 9));
  await cutOff(page, storeOf(ANA), 'Ladle', 6, Date.UTC(2026, 0, 6, 9));

  await page.goto('/#/settings');
  await button(page, 'Add to my account').click();
  await expect(page.getByText('Your earlier lessons are in your library now.')).toBeVisible();
  const lessons = page.getByRole('region', { name: 'Lessons' }).getByRole('listitem');
  await expect(lessons).toHaveCount(3);
  for (const name of ['Kitchen', 'The trip home', 'First words']) await expect(lessons.filter({ hasText: name })).toHaveCount(1);
  await expect.poll(() => databases(page)).toEqual(['glean', 'glean-device']);
  await button(page, 'Test language, change language').click();
  await expect(page.getByRole('menuitemradio', { name: 'Another 0 lessons' })).toBeVisible();
  await page.keyboard.press('Escape');

  const rescue = page.getByRole('region', { name: 'A recording was cut off before it was saved' });
  for (const [about, name, cue, take] of [['0:03', 'Kitchen', 'Cup', 'Take 3'], ['0:06', 'First words', 'Ladle', 'Take 1']] as const) {
    await expect(rescue).toContainText(about);
    await expect(rescue).toContainText(`in ${name}`);
    await button(page, 'Keep it').click();
    await expect(page.getByText('The recording is safe.')).toBeVisible();
    await expect(page.getByLabel('Lesson name')).toHaveValue(name);
    await button(page, `Open ${cue}`).click();
    await expect(button(page.getByRole('dialog'), `Play ${take}`)).toBeVisible();
    await button(page.getByRole('dialog'), 'Close').click();
    await page.goto('/#/');
  }
  await expect(lessons).toHaveCount(3);
  await expect(rescue).toHaveCount(0);
});

test('what can’t join yet stays safe, and does so the next time', async ({ page, accounts }) => {
  // This device has no room left for one lesson, for as long as the tab remembers that.
  await page.addInitScript(() => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (value: { title?: string }, key?: IDBValidKey) {
      if (sessionStorage.getItem('full') && this.transaction.db.name === 'glean' && value.title === 'First words') throw new DOMException('', 'QuotaExceededError');
      return put.call(this, value, key);
    };
  });
  await usedBefore(page);
  await page.goto('/');
  await signIn(page, accounts);
  await button(page, 'Leave for now').click();
  await expect(language(page)).toBeVisible();
  await newLesson(page);
  await paste(page, 'Ladle');
  await page.evaluate(() => sessionStorage.setItem('full', 'yes'));
  await page.goto('/#/settings');
  await button(page, 'Add to my account').click();
  await expect(page.getByText('This device is out of space, so some of your work couldn’t be added yet. It’s safe. Make some room, and Glean will try again the next time it opens.')).toBeVisible();
  await expect(page.getByText('Your earlier lessons are in your library now.')).toHaveCount(0);
  await expect(lesson(page, 'Kitchen')).toBeVisible();
  await expect(lesson(page, 'First words')).toHaveCount(0);
  expect(await databases(page)).toEqual(['glean', storeOf(ANA), 'glean-device']);

  await page.evaluate(() => sessionStorage.removeItem('full'));
  await page.reload();
  await lesson(page, 'First words').click();
  await expect(button(page, 'Open Ladle')).toBeVisible();
  expect(await databases(page)).toEqual(['glean', 'glean-device']);
});

test('a page the browser kept shows nothing until it’s known who is there', async ({ page, accounts }) => {
  await page.goto('/');
  await signIn(page, accounts);
  await newLesson(page);
  const kept = (event: string) => page.evaluate((type) => dispatchEvent(new PageTransitionEvent(type, { persisted: true })), event);
  await kept('pagehide');
  await expect(page.getByLabel('Lesson name')).toBeHidden();
  await kept('pageshow');
  await expect(page.getByLabel('Lesson name')).toBeVisible();

  // Someone signs out from another page while this one is asleep, which no news reaches.
  await kept('pagehide');
  accounts.person = null;
  await page.evaluate(async () => {
    const open = indexedDB.open('glean-device');
    await new Promise((done) => (open.onsuccess = done));
    const store = open.result.transaction('device', 'readwrite').objectStore('device');
    const row = store.get('this');
    await new Promise((done) => (row.onsuccess = done));
    store.put({ ...row.result, account: null, turn: row.result.turn + 1 });
    await new Promise((done) => (store.transaction.oncomplete = done));
    open.result.close();
  });
  const seen = page.evaluate(() => new Promise<boolean>((done) => {
    addEventListener('beforeunload', () => done(getComputedStyle(document.documentElement).visibility === 'visible'));
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  }));
  expect(await seen.catch(() => false)).toBe(false);
  await expect(title(page, 'You’re signed out')).toBeVisible();
});
