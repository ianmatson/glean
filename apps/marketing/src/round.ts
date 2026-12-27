import type { PictureId } from './pictures';

/** The order the recordings ask in. The first is the easiest to guess, whatever you speak. */
export const ROUND = ['glass', 'bottle', 'bread', 'spoon'] as const satisfies readonly PictureId[];

export type Round = { found: readonly PictureId[]; asked: PictureId | null; missed: PictureId | null };

export const NEW_ROUND: Round = { found: [], asked: null, missed: null };

/** Asks for the next picture that hasn't been found, or for the same one again. */
export function ask(round: Round): Round & { asked: PictureId } {
  if (round.asked) return { ...round, asked: round.asked, missed: null };
  const found = round.found.length < ROUND.length ? round.found : [];
  return { found, asked: ROUND.find((id) => !found.includes(id))!, missed: null };
}

/** A tap on a picture. Before a question it changes nothing. */
export function answer(round: Round, id: PictureId): Round {
  if (!round.asked) return round;
  if (id === round.asked) return { found: [...round.found, id], asked: null, missed: null };
  return round.found.includes(id) ? round : { ...round, missed: id };
}
