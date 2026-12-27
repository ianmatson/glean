import { createBackup } from './backup';
import { Changed, current } from './db';
import { library } from './library.svelte';
import { prefs } from './prefs.svelte';

/** Makes a backup and hands it to the browser to keep. Gives its file name. */
export async function saveBackup(lessonId?: string): Promise<string> {
  await library.settled();
  const store = current();
  const { rows, version } = await store.snapshot();
  const title = lessonId ? rows.lessons.find(lesson => lesson.id === lessonId)?.title : 'library';
  if (title === undefined) throw new Changed();
  const file = await createBackup(rows, lessonId);
  // Never hand out a mix of rows and files from two revisions.
  if (await store.version() !== version) throw new Changed();
  const name = title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'lesson';
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), { href: url, download: `glean-${name}-${date}.glean` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  if (!lessonId) prefs.set({ saved: Date.now() });
  return link.download;
}
