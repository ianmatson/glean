export type Stage = 'prepare' | 'interact' | 'review';
export type Route = { name: 'library' } | { name: 'new' } | { name: 'backup' } | { name: 'lesson'; id: string; stage: Stage };

export function parse(hash: string): Route {
  const [first, id, stage] = hash.replace(/^#\/?/, '').split('/');
  if (first === 'new' || first === 'backup') return { name: first };
  if (first === 'lesson' && id) return { name: 'lesson', id, stage: stage === 'interact' || stage === 'review' ? stage : 'prepare' };
  return { name: 'library' };
}

// The hash keeps every screen linkable without any server rules.
class Router {
  current = $state.raw<Route>(parse(typeof location === 'undefined' ? '' : location.hash));

  constructor() {
    globalThis.addEventListener?.('hashchange', () => (this.current = parse(location.hash)));
  }
}

export const router = new Router();
export const go = (path: string) => void (location.hash = path);
export const lessonPath = (id: string, stage: Stage) => `#/lesson/${id}/${stage}`;
