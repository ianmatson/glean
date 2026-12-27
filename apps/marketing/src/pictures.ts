// The six words the page is made of. Each has one recording in public/demo and
// a photograph in public/table; credits.txt covers both.
export const PICTURES = {
  lime: { name: 'lime', word: 'jeruk nipis' },
  glass: { name: 'glass', word: 'gelas' },
  sugar: { name: 'sugar', word: 'gula' },
  spoon: { name: 'spoon', word: 'sendok' },
  bottle: { name: 'bottle', word: 'botol' },
  bread: { name: 'bread', word: 'roti' },
} as const;

export type PictureId = keyof typeof PICTURES;

/** Making tea with lime: four photographs of the same glass. Each step has one word we have a recording of. */
export const STEPS = [
  { photo: 'step-pour', action: 'Pour tea into a glass', word: 'glass' },
  { photo: 'step-lime', action: 'Squeeze in some lime', word: 'lime' },
  { photo: 'step-sugar', action: 'Add a little sugar', word: 'sugar' },
  { photo: 'step-stir', action: 'Stir it with a spoon', word: 'spoon' },
] as const satisfies readonly { photo: string; action: string; word: PictureId }[];

/** The same photograph at three widths, for the browser to choose from. */
export const photograph = (name: PictureId | (typeof STEPS)[number]['photo']) => ({
  src: `/table/${name}.webp`,
  srcset: `/table/${name}-480.webp 480w, /table/${name}.webp 960w, /table/${name}-1254.webp 1254w`,
  width: 960,
  height: 960,
});

/** The language of the recordings, so screen readers can pronounce the words. */
export const SPOKEN = 'id';
