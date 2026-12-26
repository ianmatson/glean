import waveforms from './waveforms.json';

export const WORDS = [
  { id: 'cat', word: 'kucing', means: 'Cat', speaker: 'Dvnfit' },
  { id: 'dog', word: 'anjing', means: 'Dog', speaker: 'Xbypass' },
  { id: 'bird', word: 'burung', means: 'Bird', speaker: 'Dvnfit' },
  { id: 'chicken', word: 'ayam', means: 'Chicken', speaker: 'Xbypass' },
  { id: 'cow', word: 'sapi', means: 'Cow', speaker: 'Dvnfit' },
  { id: 'goat', word: 'kambing', means: 'Goat', speaker: 'Dvnfit' },
] as const;
export type Word = (typeof WORDS)[number];

export const secondsOf = (word: Word) => waveforms[word.id].duration;

/** Tick marks round a dial, clockwise from the top, as long as the voice is loud. Same drawing as the app. */
export function ticks(word: Word, count: number, inner = 31, shortest = 2, longest = 18): string {
  const { peaks } = waveforms[word.id];
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * peaks.length) / count);
    const peak = Math.max(...peaks.slice(from, Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / count))));
    const angle = (i / count) * Math.PI * 2;
    const [x, y] = [Math.sin(angle), -Math.cos(angle)];
    const outer = inner + shortest + peak * (longest - shortest);
    return `M${(50 + x * inner).toFixed(2)} ${(50 + y * inner).toFixed(2)}L${(50 + x * outer).toFixed(2)} ${(50 + y * outer).toFixed(2)}`;
  }).join('');
}
