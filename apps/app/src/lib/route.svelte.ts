import { flushSync, tick } from 'svelte';
import { view } from '../../../../packages/telemetry/browser';

export const ACTIVITIES = ['table', 'record', 'check', 'practice', 'review', 'quiz', 'compare', 'listen'] as const;
export type Activity = (typeof ACTIVITIES)[number];
export type Route =
  | { name: 'home' | 'new' | 'library' | 'settings' | 'connections' | 'import' }
  /** An app that asks to be connected, or a lesson one has suggested. */
  | { name: 'connect' | 'draft'; id: string }
  | { name: 'sample'; activity?: Activity }
  | { name: 'lesson'; id: string }
  /** Without a lesson, it works through whatever the library is showing. */
  | { name: 'activity'; activity: Activity; lesson?: string };

/** The first release's names for the three stages. Old links and bookmarks still work. */
const BEFORE: Record<string, Activity | undefined> = { interact: 'table' };
const activityOf = (name: string | undefined) => ACTIVITIES.find((activity) => activity === (BEFORE[name ?? ''] ?? name));

export function parse(hash: string): { route: Route; query: URLSearchParams } {
  const [path = '', search = ''] = hash.replace(/^#\/?/, '').split('?');
  const query = new URLSearchParams(search);
  const [first, second, third] = path.split('/').map(decode);
  const route = ((): Route => {
    if (first === 'new' || first === 'settings' || first === 'connections' || first === 'import') return { name: first };
    if (first === 'connect' || first === 'draft') return second ? { name: first, id: second } : { name: 'connections' };
    if (first === 'backup') return { name: 'settings' };
    if (first === 'sample') return { name: 'sample', activity: activityOf(second) };
    if (first === 'library') {
      const activity = activityOf(second);
      return activity ? { name: 'activity', activity } : { name: 'library' };
    }
    if (first === 'lesson' && second) {
      const activity = activityOf(third);
      return activity ? { name: 'activity', activity, lesson: second } : { name: 'lesson', id: second };
    }
    return { name: 'home' };
  })();
  return { route, query };
}

function decode(part: string) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

type Query = Record<string, string | undefined>;
export function path(where: string, query: Query = {}): string {
  const used = Object.entries(query).filter((entry): entry is [string, string] => !!entry[1]);
  return `#/${where}${used.length ? `?${new URLSearchParams(used)}` : ''}`;
}
export const lessonPath = (id: string, activity?: Activity, query?: Query) => path(`lesson/${id}${activity ? `/${activity}` : ''}`, query);
export const libraryPath = (query: Query = {}, activity?: Activity) => path(`library${activity ? `/${activity}` : ''}`, query);

const still = () => !document.startViewTransition || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;
let pressed: Element | null = null;
/** Enough pictures to follow by eye. More would only slow the change down. */
const MOVING = 9;

/** How long a screen may hold on for its pictures, in milliseconds. Short enough not to be felt after a tap. */
const PATIENCE = 120;

/** Names the pictures in view, so those on both screens travel from one to the other. */
function carry(from?: ReadonlySet<string>) {
  const named = new Map<string, HTMLElement>();
  // The same picture may be there twice. The one that was tapped is the one that moves.
  const close = pressed?.isConnected ? pressed.querySelectorAll<HTMLElement>('[data-keep]') : [];
  for (const element of [...close, ...document.querySelectorAll<HTMLElement>('[data-keep]')]) {
    if (named.size >= MOVING) break;
    const name = element.dataset.keep!;
    if (named.has(name) || (from && !from.has(name))) continue;
    const box = element.getBoundingClientRect();
    if (!box.width || box.bottom <= 0 || box.top >= innerHeight || box.right <= 0 || box.left >= innerWidth) continue;
    element.style.viewTransitionName = name;
    element.style.setProperty('view-transition-class', 'picture');
    named.set(name, element);
    // It's already arriving, so it needn't make an entrance as well.
    for (let node: Element | null = from ? element : null; node; node = node.parentElement) node.getAnimations().forEach((animation) => animation instanceof CSSAnimation && animation.finish());
  }
  return { names: new Set(named.keys()), elements: [...named.values()], clear: () => named.forEach((element) => (element.style.viewTransitionName = '')) };
}

/** A blank in place of a picture would fade over the one that's travelling and turn it pale. What isn't here in time doesn't travel. */
async function filled(elements: HTMLElement[]) {
  const end = performance.now() + PATIENCE;
  const blank = (element: HTMLElement) => !!element.querySelector('[data-loading]') || [...element.querySelectorAll('img')].some((image) => !image.complete);
  while (elements.some(blank) && performance.now() < end) await new Promise((resolve) => setTimeout(resolve, 8));
  for (const element of elements) {
    if (blank(element)) element.style.viewTransitionName = '';
    // It came in on the way, so it needn't fade in as well.
    else for (const image of element.querySelectorAll('img')) image.getAnimations().forEach((animation) => animation instanceof CSSAnimation && animation.finish());
  }
}

/** Draws a new screen at once, from its top or where it was left, and tells a screen reader what it is. */
function settle(scroll: number) {
  flushSync();
  scrollTo(0, scroll);
  // From one field straight to the next, a phone keeps its keyboard up. Otherwise reading starts at the title.
  const start = document.querySelector<HTMLElement>('[data-start]') ?? document.querySelector<HTMLElement>('h1');
  start?.focus({ preventScroll: true });
}

/** A screen that had to wait for what it shows is read from its title too, unless someone is already doing something there. */
export async function arrived() {
  await tick();
  if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
}

interface Entry {
  at?: number;
  /** Partway through a screen. */
  step?: boolean;
}

/** Changes the tab's history, if the browser will have it. After a hundred times in ten seconds WebKit throws instead. */
function allowed(change: () => void) {
  try {
    change();
    return true;
  } catch {
    return false;
  }
}

// Hashes can include draft or lesson IDs and OAuth parameters. Keep only the
// parsed screen name, including transitions that use replaceState.
export const screenName = (route: Route) => route.name === 'activity' ? route.activity : route.name;

// The hash keeps every screen linkable without any server rules.
class Router {
  #first = parse(typeof location === 'undefined' ? '' : location.hash);
  route = $state.raw<Route>(this.#first.route);
  query = $state.raw(this.#first.query);
  /** Runs before a screen is left. */
  leaving: () => void = () => {};
  /** Some addresses stand for another, which may take a moment to find out. What's on the screen stays until then. */
  elsewhere: (route: Route) => (() => Promise<string>) | undefined = () => undefined;

  #at = 0;
  /** Whether every place so far could be noted. One that wasn't looks new when someone comes back to it. */
  #certain = true;
  #paths: string[] = [];
  #scroll = new Map<number, number>();

  constructor() {
    if (typeof window === 'undefined' || !('history' in window)) return;
    history.scrollRestoration = 'manual';
    this.#at = (history.state as Entry | null)?.at ?? 0;
    allowed(() => history.replaceState({ ...(history.state as Entry | null), at: this.#at }, ''));
    this.#paths[this.#at] = location.hash;
    addEventListener('hashchange', () => this.#arrive());
    addEventListener('click', (event) => (pressed = (event.target as Element).closest('a, button')), { capture: true });
  }

  /** Notes which place this is, under another address if there is one. What's on the screen never depends on it. */
  #note(to?: string) {
    if (allowed(() => history.replaceState({ at: this.#at }, '', to))) return true;
    // The address can still change the ordinary way.
    if (to !== undefined) allowed(() => location.replace(to));
    return false;
  }

  #arrive() {
    const before = this.#at;
    const shown = this.#paths[before];
    this.#scroll.set(before, scrollY);
    const known = (history.state as Entry | null)?.at;
    this.#at = known ?? before + 1;
    if (known === undefined) {
      if (!this.#note()) this.#certain = false;
      this.#paths.length = this.#at;
      this.#scroll.delete(this.#at);
    }
    this.#paths[this.#at] = location.hash;
    // When only the address had to catch up, the screen is there already.
    if (location.hash !== shown) this.#show(location.hash, known === undefined ? 0 : (this.#scroll.get(known) ?? 0), this.#at < before);
  }

  #show(hash: string, scroll: number, back = false) {
    const { route, query } = parse(hash);
    const find = this.elsewhere(route);
    if (!find) return void this.#swap(() => {
      Object.assign(this, { route, query });
      view(screenName(route));
    }, scroll, back);
    void this.#swap(async () => {
      const to = await find();
      // By the time it's known, someone may have gone on to something else.
      if (location.hash === hash) this.refine(to);
    }, 0);
  }

  /** One screen for another, in one move. Pictures on both of them travel across. */
  async #swap(change: () => unknown, scroll: number, back = false) {
    const update = () => {
      this.leaving();
      const wait = change();
      return wait instanceof Promise ? wait.then(() => settle(scroll)) : settle(scroll);
    };
    if (still()) return update();
    document.documentElement.dataset.going = back ? 'back' : 'on';
    let moving = carry();
    const transition = document.startViewTransition(async () => {
      moving.clear();
      await update();
      moving = carry(moving.names);
      await filled(moving.elements);
    });
    transition.ready.catch(() => {});
    void transition.finished.catch(() => {}).then(() => moving.clear());
    await transition.updateCallbackDone;
  }

  go(to: string) {
    if (to === location.hash) return;
    location.hash = to;
  }

  /** Brings up another screen without going anywhere, as when a language is named or changed. */
  turn = (change: () => unknown) => this.#swap(change, 0);

  /** Takes the place of this screen, so going back skips it. */
  replace(to: string) {
    this.#note(to);
    this.#paths[this.#at] = to;
    this.#show(to, 0);
  }

  /** Goes a step further within a screen. Going back undoes it, though the address stays the same. */
  step() {
    if (!(history.state as Entry | null)?.step) allowed(() => history.pushState({ at: this.#at, step: true }, ''));
  }

  /** Takes such a step back, if there was one. */
  async unstep() {
    if (typeof history === 'undefined' || !(history.state as Entry | null)?.step) return;
    const back = new Promise((resolve) => addEventListener('popstate', resolve, { once: true }));
    history.back();
    await Promise.race([back, new Promise((resolve) => setTimeout(resolve, 500))]);
  }

  /** Changes what a screen is showing without moving on or animating. */
  refine(to: string) {
    this.#note(to);
    this.#paths[this.#at] = to;
    const { route, query } = parse(to);
    this.route = route;
    this.query = query;
    view(screenName(route));
  }

  /** Back to where someone came from if that's `parent`. Otherwise straight there. */
  leave(parent: string) {
    const before = this.#certain ? this.#paths[this.#at - 1] : undefined;
    if (before !== undefined && before.split('?')[0] === parent.split('?')[0]) history.back();
    else this.replace(parent);
  }
}

export const router = new Router();
