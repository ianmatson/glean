import {
  dateChrono, defineScheduler, Rating, schedulerDesiredRetentionMiddleware,
  schedulerLearningStepsMiddleware, schedulerMaximumIntervalMiddleware, schedulerMonotonicIntervalMiddleware,
} from 'ts-fsrs';
import { FSRS6Model, FSRS6_DEFAULT_WEIGHTS } from 'ts-fsrs/models/fsrs-6';
import type { Attempt } from './types.ts';

// Use the same model on every device. Install only the policies we use so
// there's no dynamic model download or random change between preview and save.
const scheduler = defineScheduler({ model: FSRS6Model, chrono: dateChrono })
  .use(schedulerDesiredRetentionMiddleware, schedulerLearningStepsMiddleware,
    schedulerMaximumIntervalMiddleware, schedulerMonotonicIntervalMiddleware)
  .create({ config: {
    weights: [...FSRS6_DEFAULT_WEIGHTS], desiredRetention: 0.9, maximumInterval: 365,
    enableShortTerm: true, numRelearningSteps: 1, learningSteps: ['10m'], relearningSteps: ['10m'],
    fractionalDays: false,
  } });

const ratings = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good } as const;
type Memory = Pick<Attempt, 'due' | 'stability' | 'difficulty' | 'state'>;

/** A single learning step always has index zero. FSRS only needs the
 * previous state and elapsed time, not the item's full practice history. */
export function schedule(last: Attempt | undefined, grade: Attempt['grade'], at: number): Memory {
  const now = new Date(at);
  const prior = last ? {
    lastReviewAt: new Date(last.at), dueAt: new Date(last.due), state: last.state,
    difficulty: last.difficulty, stability: last.stability, learningStep: 0,
    scheduleStatus: last.state === 2 ? 'review' as const : 'learning' as const,
  } : scheduler.newCard({ now });
  const { card } = scheduler.review({ now, card: prior, grade: ratings[grade] });
  const { stability, difficulty, state } = card;
  if (state === 0) throw new Error('No review scheduled');
  // With just one learning step, FSRS keeps an effortful success on that
  // step indefinitely. Two spaced successes earn a day and unlock the reverse.
  if (state !== 2 && grade === 'hard' && last?.grade === 'hard' && at >= last.due) {
    return { stability, difficulty, state: 2, due: at + 86_400_000 };
  }
  // A quick correction is weak evidence of lasting recall. Check it again
  // within a day even if the word used to be very familiar.
  const due = last?.grade === 'again' && at < last.due
    ? Math.min(+card.dueAt, at + 86_400_000) : +card.dueAt;
  return { stability, difficulty, state, due };
}
