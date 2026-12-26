import { readOne } from './db';
import type { MediaRef } from './types';

const urls = new Map<string, Promise<string>>();

async function load(ref: MediaRef): Promise<string> {
  if (ref.kind === 'blob') {
    const stored = await readOne('blobs', ref.id);
    if (!stored) throw new Error('This file is missing from this device.');
    return URL.createObjectURL(new Blob([stored.data], { type: stored.type }));
  }
  // Sample sound is read whole: Safari asks for byte ranges, which a cached
  // offline response can't answer.
  const response = await fetch(ref.path);
  if (!response.ok || response.headers.get('content-type')?.startsWith('text/html')) throw new Error('This sample file could not be loaded.');
  return URL.createObjectURL(await response.blob());
}

const keyOf = (ref: MediaRef) => (ref.kind === 'blob' ? ref.id : ref.path);

export function mediaUrl(ref: MediaRef): Promise<string> {
  const key = keyOf(ref);
  let url = urls.get(key);
  if (!url) {
    url = load(ref);
    urls.set(key, url);
    url.catch(() => urls.delete(key));
  }
  return url;
}

export function releaseMedia(ref: MediaRef | null) {
  if (!ref) return;
  void urls.get(keyOf(ref))?.then(URL.revokeObjectURL, () => {});
  urls.delete(keyOf(ref));
}
