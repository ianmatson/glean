import { track, type ImportMetrics } from '../../../../packages/telemetry/browser';
import { Changed, current, withMediaLock, type Change } from './db';
import { marker, owner, startImport, type ImportSpec } from './immerse-recovery';
import type { ImmersePlan } from './immerse';
import { checkSize } from './large-backup';
import { checkRows, IMAGE_TYPE, LIMITS, references, SOUND_TYPE } from './library-format';
import type { Library } from './library.svelte';
import type { MediaRef } from './types';

const invalid = () => new DOMException('Invalid Immerse data', 'DataError');

/** Bind readers to the approved rows. checkRows needs only the kind of each file. */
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

interface Request {
  spec: ImportSpec;
  languageId: string;
  recoveryId?: string;
  plan: () => Promise<ImmersePlan>;
  signal?: AbortSignal;
  progress?: (done: number, total: number) => void;
  metrics: ImportMetrics;
  elapsed: () => void;
}

export async function saveImmerse(library: Library, accountId: string, request: Request) {
  const { signal, progress, metrics, elapsed, recoveryId } = request;
  signal?.throwIfAborted();
  const turn = await owner(accountId);
  const confirm = async () => {
    if (turn !== await owner(accountId)) throw new DOMException('Account changed', 'InvalidStateError');
    signal?.throwIfAborted();
  };

  return withMediaLock(async () => {
    await confirm();
    const job = await startImport(request.spec, request.languageId, metrics, recoveryId);
    const note = (operation: ImportMetrics['operation']) => {
      metrics.operation = operation;
      elapsed();
      job.note();
    };
    let count = 0;
    try {
      note('prepare');
      const rows = reviewed(await request.plan());
      await library.write(async () => {
        await confirm();
        const language = library.language(rows.language.id);
        if (language?.sample || (!language && rows.existingLanguage)) throw new DOMException('Language changed', 'InvalidStateError');

        // Treat an existing lesson as a whole. Reimporting must not restore a
        // deleted card, replace a correction or append a discarded take.
        const lessons = rows.lessons.filter(lesson => !library.lesson(lesson.id));
        const lessonIds = new Set(lessons.map(lesson => lesson.id));
        const items = rows.items.filter(item => lessonIds.has(item.lessonId));
        const itemIds = new Set(items.map(item => item.id));
        const clips = rows.clips.filter(clip => itemIds.has(clip.itemId));
        const clipIds = new Set(clips.map(clip => clip.id));
        if (items.some(item => library.item(item.id)) || library.clips.some(clip => clipIds.has(clip.id))) throw new Changed();

        const changes: Change[] = [];
        if (lessons.length && !language) changes.push({ store: 'languages', put: rows.language });
        for (const put of lessons) changes.push({ store: 'lessons', put });
        for (const put of items) changes.push({ store: 'items', put });
        for (const put of clips) changes.push({ store: 'clips', put });

        const store = current();
        const slots = [...rows.media.values()].filter(slot => itemIds.has(slot.itemId));
        const saved = await job.readFiles();
        const existing = saved.size ? new Set(await store.keys('blobs', 'imm-')) : new Set<string>();
        const live = saved.size ? new Set(references(library)) : new Set<string>();
        const remaining = [];
        metrics.stage = 'save';
        metrics.files = slots.length;
        note('verify');
        for (const [index, slot] of slots.entries()) {
          const { id } = slot;
          if (live.has(id)) throw new Changed();
          const size = saved.get(id);
          if (size && existing.has(id)) {
            metrics.bytes += size;
            metrics.reused++;
          } else remaining.push({ slot, index });
          saved.delete(id);
          changes.push({ store: 'meta', remove: marker(id) });
        }
        // Another device may have published a whole lesson since the interruption.
        for (const id of saved.keys()) {
          changes.push({ store: 'meta', remove: marker(id) });
          if (!live.has(id)) changes.push({ store: 'blobs', remove: id });
        }
        checkSize(metrics.reused, metrics.bytes);
        const completed = (done: number) => {
          metrics.completed_files = done;
          metrics.percent = slots.length ? Math.floor(100 * done / slots.length) : 100;
        };
        completed(metrics.reused);
        if (recoveryId) track('immerse_import_resumed', metrics);
        if (remaining.length) {
          progress?.(metrics.reused, slots.length);
          track('immerse_import_progress', metrics);
        }
        for (const { slot, index } of remaining) {
          signal?.throwIfAborted();
          const { id } = slot;
          metrics.file_index = index + 1;
          metrics.media = slot.type === 'image/jpeg' ? 'image' : 'audio';
          metrics.source_bytes = slot.size;
          note('read');
          const { data, type } = await slot.read(() => note('decode'));
          signal?.throwIfAborted();
          const allowed = metrics.media === 'image' ? IMAGE_TYPE : SOUND_TYPE;
          if (!data.byteLength || data.byteLength > LIMITS.file || !allowed.test(type)) throw invalid();
          const done = metrics.completed_files + 1;
          const bytes = metrics.bytes + data.byteLength;
          checkSize(done, bytes);
          note('stage');
          const before = Math.floor(metrics.percent / 25);
          const staging = job.stage(id, done, bytes);
          await store.stage({ id, type, data }, [], staging);
          metrics.bytes = bytes;
          completed(done);
          if (done < slots.length) {
            if (Math.floor(metrics.percent / 25) > before) track('immerse_import_progress', metrics);
            progress?.(done, slots.length);
          }
        }
        await confirm();
        metrics.stage = 'commit';
        note('commit');
        track('immerse_import_progress', metrics);
        progress?.(slots.length || 1, slots.length || 1);
        count = lessons.length;
        return [...changes, ...job.finish()];
      }, true);
      return count;
    } catch (error) {
      await job.stop(!!signal?.aborted).catch(() => {});
      throw error;
    } finally {
      job.close();
    }
  }, signal);
}
