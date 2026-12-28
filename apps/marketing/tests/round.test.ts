import { expect, it } from 'vitest';
import { answer, ask, NEW_ROUND } from '../src/round';

// A whole round is played in tests/e2e. These are the presses it doesn't make.
it('plays the same word again after a wrong picture', () => {
  const first = ask(NEW_ROUND);
  expect(ask(answer(first, 'spoon'))).toEqual(first);
});

it('ignores a picture pressed before a question, or one already found', () => {
  expect(answer(NEW_ROUND, 'glass')).toEqual(NEW_ROUND);
  const first = ask(NEW_ROUND);
  const second = ask(answer(first, first.asked));
  expect(answer(second, first.asked)).toEqual(second);
});
