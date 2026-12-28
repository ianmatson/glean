import { withStagedMedia } from './backup';
import { Changed, current, FIRST, libraryOf, type Change } from './db';
import { read as readDevice } from './device';
import type { ImmersePlan } from './immerse';
import { checkSize } from './large-backup';
import { checkRows, IMAGE_TYPE, LIMITS, sha256, SOUND_TYPE } from './library-format';
import type { Library } from './library.svelte';
import type { MediaRef } from './types';

const invalid = () => new DOMException('Invalid Immerse data', 'DataError');

async function owner(accountId: string) {
  const { account, first, turn } = await readDevice();
  if (!account || account !== accountId || current().name !== (first === account ? FIRST : libraryOf(account))) {
    throw new DOMException('Account changed', 'InvalidStateError');
  }
  return turn;
}

/** Bind the readers to the exact rows approved in the preview, before waiting
 * for the sync lock. checkRows needs only the kind of each file at this point. */
function reviewed(plan: ImmersePlan) {
  const media = new Map(plan.media.map(slot => [slot.id, { ...slot, type: '' }]));
  if (media.size !== plan.media.length) throw invalid();
  const bind = (ref: MediaRef, itemId: string, type: string) => {
    const slot = ref.kind === 'blob' && media.get(ref.id);
    if (!slot || slot.itemId !== itemId || slot.id.startsWith('draft-')) throw invalid();
    slot.type = type;
  };
  for (const item of plan.items) if (item.image) bind(item.image, item.id, 'image/jpeg');
  for (const clip of plan.clips) {
    if (clip.source !== 'imported') throw invalid();
    bind(clip.media, clip.itemId, 'audio/mp4');
  }
  const rows = checkRows({ ...plan }, media);
  const language = rows.languages[0];
  if (!language || rows.languages.length !== 1 || language.sample || !language.name.trim()
    || rows.lessons.some(lesson => lesson.sample || lesson.photos?.length)) throw invalid();
  return { ...rows, language, media, existingLanguage: plan.existingLanguage };
}

export async function saveImmerse(library: Library, accountId: string, plan: ImmersePlan,
  signal?: AbortSignal, progress?: (done: number, total: number) => void): Promise<number> {
  signal?.throwIfAborted();
  const rows = reviewed(plan);
  const turn = await owner(accountId);
  const confirm = async () => {
    if (turn !== await owner(accountId)) throw new DOMException('Account changed', 'InvalidStateError');
    signal?.throwIfAborted();
  };

  return withStagedMedia(async staged => {
    let count = 0;
    await library.write(async () => {
      await confirm();
      const language = library.language(rows.language.id);
      if (language?.sample || (!language && rows.existingLanguage)) throw new DOMException('Language changed', 'InvalidStateError');

      // Treat an existing lesson as a whole. Reimporting must not restore a
      // deleted card, replace a correction or append a discarded take.
      const lessons = rows.lessons.filter(lesson => !library.lesson(lesson.id));
      if (!lessons.length) return [];
      const lessonIds = new Set(lessons.map(lesson => lesson.id));
      const items = rows.items.filter(item => lessonIds.has(item.lessonId));
      const itemIds = new Set(items.map(item => item.id));
      const clips = rows.clips.filter(clip => itemIds.has(clip.itemId));
      const clipIds = new Set(clips.map(clip => clip.id));
      if (items.some(item => library.item(item.id)) || library.clips.some(clip => clipIds.has(clip.id))) throw new Changed();

      const changes: Change[] = [];
      if (!language) changes.push({ store: 'languages', put: rows.language });
      for (const put of lessons) changes.push({ store: 'lessons', put });
      for (const put of items) changes.push({ store: 'items', put });
      for (const put of clips) changes.push({ store: 'clips', put });

      const store = current();
      const slots = [...rows.media.values()].filter(slot => itemIds.has(slot.itemId));
      const pending = new Set(await store.keys('meta', 'incoming:'));
      let bytes = 0;
      if (slots.length) progress?.(0, slots.length);
      for (const [index, slot] of slots.entries()) {
        signal?.throwIfAborted();
        const file = await slot.read();
        signal?.throwIfAborted();
        const allowed = slot.type === 'image/jpeg' ? IMAGE_TYPE : SOUND_TYPE;
        if (!file.size || file.size > LIMITS.file || !allowed.test(file.type)) throw invalid();
        bytes += file.size;
        checkSize(index + 1, bytes);
        const { id } = slot;
        const marker = 'incoming:' + id;
        const data = await file.arrayBuffer();
        signal?.throwIfAborted();
        if (pending.has(marker)) {
          // An interrupted import can leave this ID staged. Only publish
          // those bytes after comparing them with the selected file.
          staged.push(id);
          const old = await store.one('blobs', id);
          if (!old || old.type !== file.type || await sha256(old.data) !== await sha256(data)) throw new Changed();
        } else {
          await store.stage({ id, type: file.type, data }, []);
          staged.push(id);
        }
        changes.push({ store: 'meta', remove: marker });
        if (index + 1 < slots.length) progress?.(index + 1, slots.length);
      }
      await confirm();
      // The final notification marks the handoff to the atomic write. A
      // transcript-only import can go straight from preparing to finishing.
      progress?.(slots.length || 1, slots.length || 1);
      count = lessons.length;
      return changes;
    }, true);
    return count;
  }, signal);
}
