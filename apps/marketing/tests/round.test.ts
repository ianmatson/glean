import { expect, it } from 'vitest';
import type { PictureId } from '../src/pictures';
import { answer, ask, NEW_ROUND, ROUND, type Round } from '../src/round';

const find = (round: Round) => {
  const next = ask(round);
  return answer(next, next.asked);
};

it('asks for the same word until it is found', () => {
  const first = ask(NEW_ROUND);
  expect(ask(first)).toEqual(first);
  expect(answer(first, first.asked)).toEqual({ found: [first.asked], asked: null, missed: null });
});

it('keeps the question open after a wrong picture, and drops the mark when the word is played again', () => {
  const first = ask(NEW_ROUND);
  const wrong = answer(first, 'spoon');
  expect(wrong).toEqual({ found: [], asked: first.asked, missed: 'spoon' });
  expect(ask(wrong)).toEqual(first);
  expect(answer(wrong, first.asked).found).toEqual([first.asked]);
});

it('counts nothing when a picture is tapped before a question', () => {
  for (const id of ROUND) expect(answer(NEW_ROUND, id)).toBe(NEW_ROUND);
});

it('does not call a picture that was already found a mistake', () => {
  const second = ask(find(NEW_ROUND));
  const [already] = second.found as [PictureId];
  expect(answer(second, already)).toBe(second);
});

it('asks for every picture once, then starts again', () => {
  let round = NEW_ROUND;
  for (let turn = 1; turn <= ROUND.length; turn++) {
    round = find(round);
    expect(new Set(round.found).size).toBe(turn);
  }
  expect([...round.found].sort()).toEqual([...ROUND].sort());
  expect(ask(round)).toEqual({ found: [], asked: ROUND[0], missed: null });
});
