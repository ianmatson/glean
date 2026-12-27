import { createSubscriber } from 'svelte/reactivity';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The time, for whatever changes just because it passes. It catches up at once when someone comes back to the page. */
class Clock {
  #follow = createSubscriber((update) => {
    const timer = setInterval(() => document.hidden || update(), 20_000);
    document.addEventListener('visibilitychange', update);
    addEventListener('focus', update);
    addEventListener('pageshow', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
      removeEventListener('focus', update);
      removeEventListener('pageshow', update);
    };
  });

  get now() {
    this.#follow();
    return Date.now();
  }
}
export const clock = new Clock();

const count = (amount: number, unit: string) => `${amount} ${unit}${amount === 1 ? '' : 's'}`;

/** How long until something comes back, short enough for a button. `whole` spells it out. */
export function wait(ms: number, whole = false): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 60) return whole ? count(minutes, 'minute') : `${minutes} min`;
  const hours = Math.round(ms / HOUR);
  if (hours < 24) return whole ? count(hours, 'hour') : `${hours} hr`;
  const days = Math.round(ms / DAY);
  if (days < 60) return count(days, 'day');
  if (days < 365) return count(Math.round(days / 30.4), 'month');
  const years = Math.round(days / 36.5) / 10;
  return count(years, 'year');
}

const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' });

/** When there's something to practice again. */
export function nextUp(at: number, now: number): string {
  const left = at - now;
  if (left < HOUR) return `Next up in ${count(Math.max(1, Math.ceil(left / MINUTE)), 'minute')}`;
  const day = new Date(now);
  if (new Date(at).toDateString() === day.toDateString()) return `Next up in ${count(Math.round(left / HOUR), 'hour')}`;
  day.setDate(day.getDate() + 1);
  return `Next up ${new Date(at).toDateString() === day.toDateString() ? 'tomorrow' : date.format(at)}`;
}
