import React, { type JSX } from 'react';
import type { DailyPublicPuzzle } from '@initial-baseball/shared';
import { ActiveDailyNineLeaderboard } from './DailyNineLeaderboard';

export function DailyGameplayFooter({ refined, totalPoints, puzzle, officialEdition, signedPrimary = false, showLeaderboard }: {
  refined: boolean;
  totalPoints: number;
  puzzle: DailyPublicPuzzle;
  officialEdition: boolean;
  signedPrimary?: boolean;
  showLeaderboard: boolean;
}): JSX.Element | null {
  const leaderboard = showLeaderboard
    ? <ActiveDailyNineLeaderboard key={puzzle.id} puzzle={puzzle} officialEdition={officialEdition} signedPrimary={signedPrimary} />
    : null;
  if (!refined) return leaderboard;
  return <RefinedGameFooter totalPoints={totalPoints}>{leaderboard}</RefinedGameFooter>;
}

export function RefinedGameFooter({ totalPoints, children }: {
  totalPoints: number; children?: JSX.Element | false | null;
}): JSX.Element {
  return (
    <div className="refined-game-footer">
      <div className="refined-game-total" aria-live="polite" aria-atomic="true">
        <span>Total points</span> <strong>{totalPoints.toLocaleString('en-US')}</strong>
      </div>
      {children}
    </div>
  );
}
