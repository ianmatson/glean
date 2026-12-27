import { library, newId } from './library.svelte';
import * as recall from './recall';
import type { Grade, Prompt } from './recall';
import type { Item } from './types';

export type { Direction, Grade, Prompt } from './recall';

export const plan = (items: readonly Item[], now?: number) => recall.plan(library, items, now);
export const valid = (prompt: Prompt) => recall.valid(library, prompt);
export const intervals = (prompt: Prompt, now?: number) => recall.intervals(library, prompt, now);
export const retry = (prompt: Prompt) => recall.retry(library, prompt);

export async function grade(prompt: Prompt, grade: Grade): Promise<boolean> {
  let saved = false;
  await library.write(() => {
    const result = recall.gradeItem(library, prompt, grade, newId());
    if (!result) return [];
    saved = true;
    return [{ store: 'items', put: result.item }];
  }, false, true);
  return saved;
}
