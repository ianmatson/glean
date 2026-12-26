import { readOne } from './db';
import type { Clip } from './types';
import samples from './waveforms.json';

/** Loudness through a recording, start to end, each 0 to 1. */
export type Voice = readonly number[];

const STEPS = 256;
// Decoding expands a file many times over, so long imports keep a plain ring.
const LONGEST = 120;
const LARGEST_UNTIMED = 1024 * 1024;

/** Measured ahead of time for the bundled recordings. See /animals/credits.txt. */
export function sampleVoice(clip: Clip): Voice | null {
  if (clip.media.kind !== 'asset') return null;
  const name = clip.media.path.match(/([a-z]+)\.wav$/)?.[1];
  return (samples as Record<string, { peaks: number[] } | undefined>)[name ?? '']?.peaks ?? null;
}

/** The loudest moment in each of `steps` equal parts, scaled so the loudest is 1. */
export function measure(channels: readonly Float32Array[], steps = STEPS): Voice {
  const length = channels[0]?.length ?? 0;
  const peaks = Array.from({ length: steps }, (_, step) => {
    let peak = 0;
    const end = Math.max(Math.floor((step * length) / steps) + 1, Math.floor(((step + 1) * length) / steps));
    for (const samples of channels) for (let i = Math.floor((step * length) / steps); i < end && i < length; i++) peak = Math.max(peak, Math.abs(samples[i]!));
    return peak;
  });
  const loudest = Math.max(...peaks);
  return loudest > 0 ? peaks.map((peak) => peak / loudest) : peaks;
}

const known = new Map<string, Promise<Voice | null>>();
let queue: Promise<unknown> = Promise.resolve();

async function decode(clip: Clip): Promise<Voice | null> {
  if (clip.media.kind !== 'blob' || typeof OfflineAudioContext === 'undefined') return null;
  if (clip.seconds !== null && clip.seconds > LONGEST) return null;
  const stored = await readOne('blobs', clip.media.id);
  if (!stored || (clip.seconds === null && stored.data.byteLength > LARGEST_UNTIMED)) return null;
  const sound = await new OfflineAudioContext(1, 1, 16_000).decodeAudioData(stored.data);
  return measure(Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i)));
}

/** Worked out on this device, one recording at a time, and kept only in memory. */
export function voiceOf(clip: Clip): Promise<Voice | null> {
  let voice = known.get(clip.id);
  if (!voice) {
    voice = queue.then(() => decode(clip)).catch(() => null);
    queue = voice;
    known.set(clip.id, voice);
  }
  return voice;
}

/** Tick marks round a dial, clockwise from the top. Without a voice they're all the same. */
export function ticks(voice: Voice | null, count: number, inner: number, shortest: number, longest: number): string {
  let path = '';
  for (let i = 0; i < count; i++) {
    let peak = 0;
    if (voice?.length) for (let j = Math.floor((i * voice.length) / count); j < Math.max(Math.floor((i * voice.length) / count) + 1, Math.floor(((i + 1) * voice.length) / count)); j++) peak = Math.max(peak, voice[j]!);
    const angle = (i / count) * Math.PI * 2;
    const [x, y] = [Math.sin(angle), -Math.cos(angle)];
    const outer = inner + shortest + peak * (longest - shortest);
    path += `M${(50 + x * inner).toFixed(2)} ${(50 + y * inner).toFixed(2)}L${(50 + x * outer).toFixed(2)} ${(50 + y * outer).toFixed(2)}`;
  }
  return path;
}
