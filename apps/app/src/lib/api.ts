export type Problem = 'invalid_email' | 'invalid_code' | 'rate_limited' | 'unavailable' | 'unreachable';

/** Why the server didn't do what was asked. `unreachable` means nothing is known to have arrived. */
export class ApiError extends Error {
  constructor(readonly problem: Problem, readonly wait = 0) {
    super(problem);
  }
}

export interface Person {
  id: string;
  email: string;
}

const PATIENCE = 15_000;
const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

async function ask(what: string, body?: object, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const stop = new AbortController();
  const cut = () => stop.abort();
  const timer = setTimeout(cut, PATIENCE);
  signal?.addEventListener('abort', cut);
  if (signal?.aborted) cut();
  let status = 0;
  let answer: Record<string, unknown> | null = null;
  try {
    const response = await fetch(`/api/auth/${what}`, {
      credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: stop.signal,
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    status = response.status;
    answer = (await response.json()) as Record<string, unknown> | null;
  } catch {
    // No connection, or something in between answered with a page of its own.
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cut);
  }
  if (status === 200 && answer && typeof answer === 'object') return answer;
  const problem = answer?.error;
  if (status === 429) throw new ApiError('rate_limited', Number(answer?.retryAfter) || 60);
  if (status === 400 && (problem === 'invalid_email' || problem === 'invalid_code')) throw new ApiError(problem);
  throw new ApiError(status >= 400 ? 'unavailable' : 'unreachable');
}

/** Only a clear null means nobody is signed in. Anything unexpected is no answer at all. */
function who(account: unknown): Person | null {
  if (account === null) return null;
  const { id, email } = (account ?? {}) as Partial<Person>;
  if (typeof id !== 'string' || !ID.test(id) || typeof email !== 'string') throw new ApiError('unavailable');
  return { id, email };
}

export const session = async (signal?: AbortSignal) => who((await ask('session', undefined, signal)).account);
/** Sends a code. Gives the seconds until another can be sent. */
export const sendCode = async (email: string) => Number((await ask('code', { email })).retryAfter) || 60;
export async function verify(email: string, code: string): Promise<Person> {
  const person = who((await ask('verify', { email, code })).account);
  if (!person) throw new ApiError('unavailable');
  return person;
}
export const logout = async (accountId: string, signal?: AbortSignal) => void (await ask('logout', { accountId }, signal));

let last: Promise<unknown> = Promise.resolve();

/**
 * One conversation with the server at a time, whichever tab it's from. Cookies
 * then change in the order things were asked for, and a slow answer can't sign
 * someone out who has only just signed in.
 */
export async function alone<T>(task: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (!locks) {
    const next = last.then(task);
    last = next.catch(() => {});
    return next;
  }
  let started = false;
  const patience = new AbortController();
  const timer = setTimeout(() => patience.abort(), 2 * PATIENCE);
  try {
    return await locks.request('glean-account', { signal: patience.signal }, () => {
      started = true;
      clearTimeout(timer);
      return task();
    });
  } catch (error) {
    if (started || !patience.signal.aborted) throw error;
    return task(); // the tab it was waiting for has been put to sleep
  }
}
