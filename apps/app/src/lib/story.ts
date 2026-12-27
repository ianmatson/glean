import { library } from './library.svelte';
import { attempt, notice } from './notice.svelte';
import { player } from './player.svelte';
import { lessonPath, router } from './route.svelte';
import type { Item } from './types';

/** Opens a card of a story as a recording, with what was written on it as the transcript. */
export async function openAsTelling(item: Item) {
  player.stop();
  const undo = await attempt(() => library.asTelling(item.id));
  if (!undo) return;
  const to = lessonPath(item.lessonId, undefined, { telling: item.id });
  if (router.route.name === 'lesson' && router.route.id === item.lessonId) router.refine(to);
  else router.go(to);
  notice.show(`${item.cue || 'The recording'} now has its transcript line by line.`, undo);
}
