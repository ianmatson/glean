import { readOne } from './db';
import type { MediaRef } from './types';

/** A small copy for grids and lists. The original is only opened to look at closely. */
export type Size = 'whole' | 'small';
const SMALL = 440;
/** How many unused files stay ready. Thousands would otherwise pile up in memory. */
const SPARE = 160;

interface Held {
  url: Promise<string>;
  uses: number;
}
const held = new Map<string, Held>();

/** What a picture is called while it moves between screens. */
export const photoKey = (ref: MediaRef) => `photo-${(ref.kind === 'blob' ? ref.id : ref.path).replace(/\W+/g, '-')}`;
const keyOf = (ref: MediaRef, size: Size) => `${size}:${ref.kind === 'blob' ? ref.id : ref.path}`;

async function bytes(ref: MediaRef): Promise<Blob> {
  if (ref.kind === 'blob') {
    const stored = await readOne('blobs', ref.id);
    if (!stored) throw new Error('This file is missing from this device.');
    return new Blob([stored.data], { type: stored.type });
  }
  // Sample sound is read whole: Safari asks for byte ranges, which a cached
  // offline response can't answer.
  const response = await fetch(ref.path);
  if (!response.ok || response.headers.get('content-type')?.startsWith('text/html')) throw new Error('This sample file could not be loaded.');
  return response.blob();
}

// Shrinking a few at a time keeps scrolling smooth.
let working = 0;
const waiting: (() => void)[] = [];
async function turn<T>(task: () => Promise<T>): Promise<T> {
  if (working >= 3) await new Promise<void>((resolve) => waiting.push(resolve));
  working++;
  try {
    return await task();
  } finally {
    working--;
    waiting.shift()?.();
  }
}

async function shrink(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  const scale = SMALL / Math.min(bitmap.width, bitmap.height);
  if (scale >= 1) {
    bitmap.close();
    return blob;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.84))) ?? blob;
}

async function load(ref: MediaRef, size: Size): Promise<string> {
  if (size === 'whole') return URL.createObjectURL(await bytes(ref));
  return turn(async () => URL.createObjectURL(await shrink(await bytes(ref))));
}

function hold(ref: MediaRef, size: Size): Held {
  const key = keyOf(ref, size);
  const found = held.get(key) ?? { url: load(ref, size), uses: 0 };
  // Most recently wanted goes last, so the oldest is first to go.
  held.delete(key);
  held.set(key, found);
  found.url.catch(() => held.get(key) === found && held.delete(key));
  return found;
}

function trim() {
  let spare = [...held.values()].filter((entry) => !entry.uses).length;
  for (const [key, entry] of held) {
    if (spare <= SPARE) return;
    if (entry.uses) continue;
    held.delete(key);
    void entry.url.then(URL.revokeObjectURL, () => {});
    spare--;
  }
}

/** Keeps a file ready while something on screen or playing needs it. */
export function useMedia(ref: MediaRef, size: Size = 'whole'): { url: Promise<string>; release: () => void } {
  const entry = hold(ref, size);
  entry.uses++;
  let done = false;
  return {
    url: entry.url,
    release() {
      if (done) return;
      done = true;
      entry.uses--;
      trim();
    },
  };
}

/** Forgets a file that is being deleted. */
export function releaseMedia(ref: MediaRef | null) {
  if (!ref) return;
  for (const size of ['whole', 'small'] as const) {
    const key = keyOf(ref, size);
    void held.get(key)?.url.then(URL.revokeObjectURL, () => {});
    held.delete(key);
  }
}
