import { library } from './library.svelte';
import { prefs } from './prefs.svelte';

/** The language someone is in the middle of: the one last opened, or the one last worked on. */
export function currentLanguage() {
  return library.language(prefs.current.language) ?? library.language(library.lessons.toSorted((a, b) => b.updatedAt - a.updatedAt)[0]?.languageId ?? '') ?? library.languages[0];
}

/** Your own languages first, the sample last. */
export const languagesInOrder = () => library.languages.toSorted((a, b) => Number(a.sample) - Number(b.sample) || a.name.localeCompare(b.name));
