export interface Entry {
  cue: string;
  expression: string;
}
export interface Pasted {
  /** What sits between two columns, if the list has them. */
  split: string | null;
  rows: string[][];
}

const SPLITS = ['\t', ' = ', ' | ', ' – ', ' — ', ' - ', ' : ', ': ', ';'];
const MOST = 1000;

/**
 * Reads a list the way people keep them: one to a line, perhaps numbered or
 * bulleted, perhaps with a meaning beside each. A tab always means columns,
 * because nobody types one in a list. Anything else has to be on most lines.
 */
export function readList(text: string): Pasted {
  const lines = text
    .split(/\r\n?|\n/)
    .map((line) => line.replace(/^\s*(?:[-*•·‣◦–—]\s+|\(?\d{1,3}[.)]\s+)/, '').replace(/^[ \u00a0]+|\s+$/gu, ''))
    .filter((line) => line.trim())
    .slice(0, MOST);
  const split = SPLITS.map((mark) => ({ mark, lines: lines.filter((line) => line.split(mark).filter((part) => part.trim()).length > 1).length }))
    .filter(({ mark, lines: found }) => found > 0 && (mark === '\t' || found >= lines.length * 0.6))
    .sort((a, b) => Number(b.mark === '\t') - Number(a.mark === '\t') || b.lines - a.lines)[0]?.mark ?? null;
  const rows = lines.map((line) => {
    if (!split) return [line.trim()];
    const at = line.indexOf(split);
    return at < 0 ? [line.trim()] : [line.slice(0, at).trim(), line.slice(at + split.length).replaceAll('\t', ' ').trim()];
  });
  return { split, rows };
}

/** `order` says which column is which: the learner's own words, or the speaker's. */
export function entriesOf({ rows }: Pasted, order: 'cue' | 'expression' | 'cue-expression' | 'expression-cue'): Entry[] {
  const seen = new Set<string>();
  return rows
    .map(([first = '', second = '']): Entry => {
      if (order === 'cue') return { cue: [first, second].filter(Boolean).join(' '), expression: '' };
      if (order === 'expression') return { cue: '', expression: [first, second].filter(Boolean).join(' ') };
      return order === 'cue-expression' ? { cue: first, expression: second } : { cue: second, expression: first };
    })
    .filter(({ cue, expression }) => {
      const key = `${cue}\n${expression}`;
      return !!(cue || expression) && !seen.has(key) && !!seen.add(key);
    });
}
