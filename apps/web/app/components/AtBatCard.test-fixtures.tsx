import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CanonicalRevealViewModel } from '../canonicalRevealViewModel';
import type { DailyNineAtBatComparisonState } from '../dailyNineAtBatComparisonState';
import { AtBatCard } from './AtBatCard';
import type { DailyAtBatUiState } from '../dailyClientState';

export function renderCard(input: {
  requestPending: boolean;
  giveUpPending: boolean;
  selectedPlayerId?: string | null;
  query?: string;
  rulesetVersion?: 'points-v2' | 'points-v3' | 'points-v4' | 'classic-inning-v1';
  submittedResult?: {
    kind: 'strikeout';
    revealedCount: 0;
    strikeCount: number;
    outcome: 'K';
    source: 'strikeout';
  };
  nextActionLabel?: string;
  practiceOnly?: boolean;
  cumulativePoints?: number;
  revealCount?: 0 | 1 | 2 | 3 | 4;
  reveal?: CanonicalRevealViewModel | null;
  wrongGuesses?: { playerId: string; displayName: string }[];
  comparison?: DailyNineAtBatComparisonState;
  revealedHints?: DailyAtBatUiState['revealedHints'];
}): string {
  return renderToStaticMarkup(
    <AtBatCard
      atBat={{ pitchNumber: 1, initials: 'JR' }}
      rulesetVersion={input.rulesetVersion ?? 'points-v3'}
      state={{
        query: input.query ?? '',
        selectedPlayerId: input.selectedPlayerId ?? null,
        revealCount: input.revealCount ?? 0,
        revealedHints: input.revealedHints ?? [],
        strikeCount: 0,
        wrongGuesses: input.wrongGuesses ?? [],
        submittedResult: input.submittedResult ?? null,
        reveal: input.reveal ?? null,
      }}
      requestPending={input.requestPending}
      giveUpPending={input.giveUpPending}
      requestError={null}
      comparison={input.comparison ?? { status: 'idle' }}
      practiceOnly={input.practiceOnly ?? false}
      terminalAwardedPoints={input.submittedResult === undefined ? null : 0}
      cumulativePoints={input.cumulativePoints ?? 0}
      {...(input.nextActionLabel === undefined ? {} : { nextActionLabel: input.nextActionLabel })}
      onQueryChange={() => undefined}
      onSelectPlayer={() => undefined}
      onRevealHint={() => undefined}
      onSubmit={() => undefined}
      onGiveUp={() => undefined}
      onNextPitch={() => undefined}
    />,
  );
}

