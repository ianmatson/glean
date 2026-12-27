export interface Packed {
  columns: number;
  width: number;
  height: number;
}

/** Pictures are cropped a little to fill the space, but never past these shapes. */
const NARROWEST = 0.78;
const WIDEST = 1.36;

const fit = (width: number, height: number) => {
  const ratio = Math.min(WIDEST, Math.max(NARROWEST, width / height));
  return width / height > ratio ? { width: height * ratio, height } : { width, height: width / ratio };
};

/** The arrangement that makes `count` pictures as large as they can be in a space. */
export function pack(count: number, width: number, height: number, gap: number): Packed {
  let best: Packed = { columns: 1, width: 0, height: 0 };
  for (let columns = 1; columns <= Math.max(1, count); columns++) {
    const rows = Math.ceil(count / columns);
    const [across, down] = [(width - gap * (columns - 1)) / columns, (height - gap * (rows - 1)) / rows];
    if (across <= 0 || down <= 0) continue;
    const tile = fit(across, down);
    if (tile.width * tile.height > best.width * best.height * 1.02) best = { columns, ...tile };
  }
  return best;
}

/**
 * Squares with something written under each, as large as they can be. How much
 * room the writing takes depends on the square, so `under` is asked for each.
 * Below `least` they would be too small to use, and are scrolled to instead.
 */
export function squares(count: number, width: number, height: number, gap: number, under: (size: number) => number, least: number): { columns: number; size: number } {
  let best = { columns: 1, size: 0 };
  for (let columns = 1; columns <= Math.max(1, count); columns++) {
    const rows = Math.ceil(count / columns);
    const [across, down] = [(width - gap * (columns - 1)) / columns, (height - gap * (rows - 1)) / rows];
    let size = Math.min(across, down - under(across));
    size = Math.min(across, down - under(size));
    if (size > best.size && size >= least) best = { columns, size };
  }
  if (best.size) return best;
  const most = Math.max(1, Math.floor((width + gap) / (least + gap)));
  return { columns: Math.min(most, Math.max(1, count)), size: (width - gap * (most - 1)) / most };
}

/** A chosen number in a row. Whatever doesn't fit below can be scrolled to. */
export function rowsOf(columns: number, width: number, height: number, gap: number): Packed {
  const across = (width - gap * (columns - 1)) / columns;
  return { columns, ...fit(across, Math.min(across / 1.1, height)) };
}
