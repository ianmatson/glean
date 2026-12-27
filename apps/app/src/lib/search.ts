import type { Item } from './types.ts';

// Letters that don't come apart into a base letter and an accent. Someone
// searching from an ordinary keyboard should still find them.
const PLAIN: Record<string, string> = {
  ɓ: 'b', ɗ: 'd', ɖ: 'd', đ: 'd', ð: 'd', ƙ: 'k', ƴ: 'y', ɣ: 'g', ŋ: 'n', ɲ: 'n', ɛ: 'e', ə: 'e', ǝ: 'e', ɔ: 'o', ø: 'o', œ: 'oe', æ: 'ae', ɪ: 'i', ı: 'i', ʊ: 'u',
  ʉ: 'u', ɨ: 'i', ł: 'l', ɬ: 'l', ħ: 'h', ʃ: 'sh', ʒ: 'zh', θ: 'th', þ: 'th', ß: 'ss', ʋ: 'v', ƒ: 'f', ʔ: '', ʼ: '', ꞌ: '', ʻ: '', '’': '', '‘': '', "'": '', 'ǃ': '', ǀ: '', ǁ: '', ǂ: '',
};

/** Case, accents and special letters set aside, so a rough spelling still matches. */
export const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('en').replace(/[^\u0000-\u007f'’‘]|['’‘]/gu, (letter) => PLAIN[letter] ?? letter);

// Rows are replaced when they change, so a folded copy stays right for as long
// as its row exists.
const folded = new WeakMap<Item, string>();
function wordsOf(item: Item): string {
  let words = folded.get(item);
  if (words === undefined) folded.set(item, (words = fold([item.cue, item.expression, item.note, ...(item.lines ?? []).map((line) => line.text)].join('\n'))));
  return words;
}

/** Finds items that contain every part of the query, in any order. */
export function matcher(query: string): (item: Item, ...extra: string[]) => boolean {
  const parts = fold(query).split(/\s+/).filter(Boolean);
  if (!parts.length) return () => true;
  return (item, ...extra) => {
    const words = wordsOf(item);
    return parts.every((part) => words.includes(part) || extra.some((text) => fold(text).includes(part)));
  };
}
