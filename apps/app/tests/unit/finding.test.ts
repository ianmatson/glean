import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

// The app's own library, fresh for each test.
async function start() {
  globalThis.indexedDB = new IDBFactory();
  const { vi } = await import('vitest');
  vi.resetModules();
  const { library } = await import('../../src/lib/library.svelte');
  (await import('../../src/lib/db')).choose('glean');
  await library.load();
  return { library, ...(await import('../../src/lib/next')), ...(await import('../../src/lib/pool')), ...(await import('../../src/lib/route.svelte')) };
}
let app: Awaited<ReturnType<typeof start>>;
beforeEach(async () => { app = await start(); });

const sound = () => new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mp4' });
const say = (id: string) => app.library.addClip(id, sound(), 'recorded', 1);
const query = (text = '') => new URLSearchParams(text);

describe('addresses', () => {
  it('still open the screens of the first release', () => {
    expect(app.parse('#/lesson/a/interact').route).toEqual({ name: 'activity', activity: 'table', lesson: 'a' });
    expect(app.parse('#/lesson/a/prepare').route).toEqual({ name: 'lesson', id: 'a' });
    expect(app.parse('#/lesson/a/review').route).toEqual({ name: 'activity', activity: 'review', lesson: 'a' });
    expect(app.parse('#/backup').route).toEqual({ name: 'settings' });
  });

  it('open the sample at any activity', () => {
    expect(app.parse('#/sample').route).toEqual({ name: 'sample', activity: undefined });
    expect(app.parse('#/sample/quiz').route).toEqual({ name: 'sample', activity: 'quiz' });
    expect(app.parse('#/sample/nonsense').route).toEqual({ name: 'sample', activity: undefined });
  });

  it('come back the same after a round trip, and never break on a bad one', () => {
    const made = app.libraryPath({ q: 'ẹ̀kọ́ & more?', show: 'bookmarked', level: '' }, 'listen');
    const { route, query: found } = app.parse(made);
    expect(route).toEqual({ name: 'activity', activity: 'listen' });
    expect(Object.fromEntries(found)).toEqual({ q: 'ẹ̀kọ́ & more?', show: 'bookmarked' });
    expect(app.parse('#/lesson/%E0%A4%A').route).toEqual({ name: 'lesson', id: '%E0%A4%A' });
    expect(app.parse('#/nowhere').route).toEqual({ name: 'home' });
  });
});

describe('finding things to practice', () => {
  async function shelf() {
    const { library } = app;
    const kitchen = await library.createLesson({ language: 'One', title: 'Kitchen', level: 'words', cues: [{ cue: 'Cup', expression: 'kikombe' }, { cue: 'Pot' }] });
    const languageId = library.lesson(kitchen)!.languageId;
    const [cup, pot] = library.cardsOf(kitchen).map((item) => item.id) as [string, string];
    const tea = await library.createLesson({ languageId, title: 'Making tea', level: 'routines', cues: [{ cue: 'Boil' }] });
    const boil = library.cardsOf(tea)[0]!.id;
    await library.updateLesson(tea, () => ({ passes: [{ id: 'asked', name: 'Questions' }, { id: 'quiet', name: 'Nothing yet' }] }));
    const asked = await library.addItem(tea, { stepId: boil, passId: 'asked' });
    await library.addItem(tea, { stepId: boil, passId: 'quiet' });
    const story = await library.createLesson({ languageId, title: 'The river', level: 'stories' });
    const telling = await library.addTelling(story, sound(), 'recorded', 60);
    const elsewhere = await library.createLesson({ language: 'Two', title: 'Kitchen', level: 'words', cues: [{ cue: 'Cup' }] });
    await library.updateItem(library.cardsOf(elsewhere)[0]!.id, () => ({ flagged: true }));
    await Promise.all([say(cup), say(asked), library.updateItem(cup, () => ({ flagged: true })), library.updateItem(asked, () => ({ flagged: true, missed: 2, right: 1 }))]);
    return { language: library.language(languageId)!, kitchen, tea, story, cup, pot, boil, asked, telling };
  }
  const ids = (languageId: string, text = '') => app.find(languageId, query(text)).map((item) => item.id).toSorted();

  it('narrows a whole language down by every filter at once, and never mixes two languages', async () => {
    const { language, tea, cup, pot, boil, asked } = await shelf();
    expect(ids(language.id)).toEqual([cup, pot, boil, asked].toSorted()); // no story recordings, nor a step nobody has told that way
    expect(ids(language.id, 'show=bookmarked')).toEqual([cup, asked].toSorted());
    expect(ids(language.id, `show=bookmarked&lesson=${tea}`)).toEqual([asked]);
    expect(ids(language.id, 'show=bookmarked&level=words')).toEqual([cup]);
    expect(ids(language.id, 'show=unrecorded')).toEqual([pot, boil].toSorted());
    expect(ids(language.id, 'show=missed')).toEqual([asked]);
    expect(ids(language.id, 'show=unchecked')).toEqual([cup]);
    expect(ids(language.id, 'q=KIKOMBE')).toEqual([cup]);
    // A step told another way is found by the step's own name, and by its lesson's.
    expect(ids(language.id, 'q=boil')).toEqual([boil, asked].toSorted());
    expect(ids(language.id, 'q=tea+boil&show=recorded')).toEqual([asked]);
    expect(ids(language.id, 'show=whatever')).toHaveLength(4);
  });

  it('forgets a lesson that belongs to another language, or is gone', async () => {
    const { language, kitchen } = await shelf();
    const other = app.library.languages.find((entry) => entry.id !== language.id)!;
    expect(ids(language.id, `lesson=${kitchen}`)).toHaveLength(2);
    expect(ids(other.id, `lesson=${kitchen}`)).toHaveLength(1);
    expect(app.libraryPool(other, query(`show=bookmarked&lesson=${kitchen}`))).toMatchObject({ name: 'Bookmarked', back: '#/library?show=bookmarked' });
    expect(ids(language.id, 'lesson=gone')).toHaveLength(4);
  });

  it('carries what was found into practice, and back to the same place', async () => {
    const { language, cup, asked } = await shelf();
    const pool = app.libraryPool(language, query('show=bookmarked'));
    expect(pool).toMatchObject({ name: 'Bookmarked', back: '#/library?show=bookmarked' });
    expect(pool.heard.map((item) => item.id).toSorted()).toEqual([cup, asked].toSorted());
    expect(pool.lesson).toBeUndefined();
  });

  it('works through one way of telling a routine, or all of them', async () => {
    const { tea, boil, asked } = await shelf();
    const lesson = app.library.lesson(tea)!;
    const names = (text = '') => app.lessonPool(lesson, query(text)).items.map((item) => item.id);
    expect(names()).toEqual([boil]);
    expect(names('pass=asked')).toEqual([asked]);
    expect(app.lessonPool(lesson, query('pass=asked'))).toMatchObject({ name: 'Making tea, Questions', back: `#/lesson/${tea}?pass=asked` });
    expect(names('pass=all').toSorted()).toEqual([boil, asked].toSorted());
    expect(names('pass=gone')).toEqual([boil]);
  });
});

describe('what comes next', () => {
  const next = (id: string) => app.nextFor(app.library.lesson(id)!);
  const about = (id: string) => app.about(app.library.lesson(id)!);

  it('goes from pictures to a speaker to practice', async () => {
    const { library } = app;
    const lesson = await library.createLesson({ language: 'One', title: 'Kitchen', level: 'words' });
    expect([next(lesson).label, about(lesson)]).toEqual(['Add pictures', 'Nothing added yet']);
    const [cup, pot] = await library.addList(lesson, [{ cue: 'Cup', expression: '' }, { cue: 'Pot', expression: '' }]) as [string, string];
    expect(next(lesson)).toMatchObject({ label: 'Sit down together', href: `#/lesson/${lesson}/table` });
    await say(cup);
    expect(next(lesson)).toMatchObject({ label: 'Record the rest', why: '1 of 2 recorded', href: `#/lesson/${lesson}/record` });
    expect(about(lesson)).toBe('2 words, 1 recorded');
    await say(pot);
    expect(next(lesson)).toMatchObject({ label: 'Practice', href: `#/lesson/${lesson}/quiz` });
    expect(about(lesson)).toBe('2 words, all recorded');
  });

  it('listens back to every telling of a routine', async () => {
    const lesson = await app.library.createLesson({ language: 'One', title: 'Tea', level: 'routines', cues: [{ cue: 'Boil' }] });
    expect(next(lesson)).toMatchObject({ label: 'Record', why: '1 step ready for your speaker' });
    await say(app.library.cardsOf(lesson)[0]!.id);
    expect(next(lesson).href).toBe(`#/lesson/${lesson}/review`);
    await app.library.updateLesson(lesson, () => ({ passes: [{ id: 'asked', name: 'Questions' }] }));
    expect(next(lesson).href).toBe(`#/lesson/${lesson}/review?pass=all`);
  });

  it('goes from a story to its transcript, its questions and its words', async () => {
    const { library } = app;
    const lesson = await library.createLesson({ language: 'One', title: 'The river', level: 'stories' });
    expect([next(lesson).label, about(lesson)]).toEqual(['Record the story', 'Nothing recorded yet']);
    const telling = await library.addTelling(lesson, sound(), 'recorded', 60);
    expect(next(lesson).label).toBe('Write it down');
    await library.updateItem(telling, () => ({ lines: [{ id: 'l', at: 0, text: 'The river rose', checkedAt: null, marks: [{ id: 'm', from: 4, to: 9 }] }] }));
    expect(next(lesson).why).toBe('1 phrase to ask about');
    const word = await library.keepWord(telling, 'l', 'm');
    expect(next(lesson)).toMatchObject({ label: 'Record new words', href: `#/lesson/${lesson}/record` });
    expect(about(lesson)).toBe('1 recording, 1 word');
    await say(word);
    expect(next(lesson).label).toBe('Listen again');
  });

  it('never calls a story from the first release empty', async () => {
    const lesson = await app.library.createLesson({ language: 'One', title: 'The trip', level: 'stories', cues: [{ cue: 'On the train' }, { cue: 'Walking home' }] });
    await say(app.library.cardsOf(lesson)[0]!.id);
    expect(next(lesson)).toMatchObject({ label: 'Open the story', why: '2 parts, 1 recorded', href: `#/lesson/${lesson}` });
    expect(about(lesson)).toBe('2 parts, 1 recorded');
  });
});
