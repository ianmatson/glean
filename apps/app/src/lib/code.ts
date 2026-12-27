/** What a decimal digit is worth. Every script keeps its own ten in a row, from nought to nine. */
function worth(char: string) {
  let value = 0;
  while (value < 9 && /\p{Nd}/u.test(String.fromCodePoint(char.codePointAt(0)! - value - 1))) value++;
  return value;
}

/** The code in what was typed or pasted, with or without the words around it, in whatever numerals someone's keyboard writes. */
export const codeIn = (text: string) => [...text.matchAll(/\p{Nd}/gu)].map(([char]) => worth(char)).join('').slice(0, 6);

/** Enough to catch a slip. Only a code that arrives proves the rest. */
export const looksLikeEmail = (text: string) => /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(text);
