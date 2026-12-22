import React from 'react';
import type { JSX } from 'react';

export type AtBatProgressTrackerProps = {
  currentAtBat: number;
  totalAtBats?: number;
  completedAtBats: readonly number[];
  asDisclosure?: boolean;
};

/**
 * Presentation-only ordered progress: no scoring, answers, or session authority.
 * Designed for Daily Nine now and future Custom Nine gameplay.
 */
export function AtBatProgressTracker({
  currentAtBat,
  totalAtBats = 9,
  completedAtBats,
  asDisclosure = false,
}: AtBatProgressTrackerProps): JSX.Element {
  if (!Number.isInteger(totalAtBats) || totalAtBats < 1 || totalAtBats > 9
    || !Number.isInteger(currentAtBat) || currentAtBat < 1
    || currentAtBat > totalAtBats) {
    throw new Error('Invalid at-bat tracker stage.');
  }
  const completed = new Set(completedAtBats);
  if (completed.size !== completedAtBats.length
    || completedAtBats.some(n => !Number.isInteger(n) || n < 1 || n > currentAtBat)) {
    throw new Error('Invalid completed at-bat tracker positions.');
  }

  const Container = asDisclosure ? "span" : "section";
  const List = asDisclosure ? "span" : "ol";
  const Step = asDisclosure ? "span" : "li";
  return (
    <Container className="at-bat-progress" aria-label="At-bat progress">
      <List className="at-bat-progress-steps" style={{gridTemplateColumns: `repeat(${totalAtBats}, minmax(0, 1fr))`}} role={asDisclosure ? "list" : undefined}>
        {Array.from({ length: totalAtBats }, (_, i) => {
          const number = i + 1;
          const done = completed.has(number);
          const current = number === currentAtBat && !done;
          const status = done ? 'completed' : current ? 'current' : 'upcoming';
          return (
            <Step role={asDisclosure ? "listitem" : undefined} className={`at-bat-progress-step at-bat-progress-step--${status}`} key={number}
              aria-label={`At-bat ${number}: ${status}`}
              aria-current={current ? 'step' : undefined}>
              <span className="at-bat-progress-circle" aria-hidden="true">
                {done ? '✓' : number}
              </span>
            </Step>
          );
        })}
      </List>
    </Container>
  );
}
