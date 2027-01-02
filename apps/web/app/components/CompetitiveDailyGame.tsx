'use client';

import { useCompletedEditionHistory } from '../useCompletedEditionHistory';
import React, { type JSX, useEffect, useState } from 'react';
import { formatDailyShareText } from '@initial-baseball/engine';
import { createOfficialDailyCompetitiveHttpTransport } from '../officialDailyCompetitiveHttpTransport';
import type { restoreCompetitiveScorecard } from '../restoreCompetitiveScorecard';
import { createCompletedDailyShareResult } from '../dailyCompletedShareResult';
import { officialShareHeading } from '../officialLineupDisplay';
import { createDailyScorecardPoints } from '../dailyScorecard';
import { restoreCompetitiveHintSafely } from '../competitiveDailyLocalHint';
import { getBrowserDailyAtBatLockPort } from '../dailyAtBatOwnershipCoordinator';
import { DailyBannerHelp } from './DailyBannerHelp';
import { DailyGameplayHeader, type DailyGameplayHeaderContent } from './DailyGameplayHeader';
import { DailyInningGame } from './DailyInningGame';
import { GameCompleteView } from './GameCompleteView';
import { createDailyNineCompletedComparisonInput, useDailyNineCompletedComparison } from '../useDailyNineCompletedComparison';
import { useDailyNineScorecardComparisons } from '../useDailyNineScorecardComparisons';

export function CompetitiveDailyGame({ puzzleId, date, title, header }: { puzzleId: string; date: string; title?: string; header?: DailyGameplayHeaderContent }): JSX.Element {
  const [card, setCard] = useState<ReturnType<typeof restoreCompetitiveScorecard> | null>(null);
  const [localBootstrap, setLocalBootstrap] = useState<ReturnType<typeof restoreCompetitiveHintSafely> | null>(null);
  const [retry, setRetry] = useState(0);
  const [headerProgressTarget, setHeaderProgressTarget] = useState<HTMLDivElement | null>(null);
  const [message, setMessage] = useState('Opening your scorecard…');
  useEffect(() => {
    let closed = false;
    const controller = new AbortController();
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    async function play() {
      const locks = getBrowserDailyAtBatLockPort();
      if (!locks) { setMessage('This browser cannot safely open a competitive edition.'); return; }
      setMessage('Waiting to open this edition. Close it in any other tab.');
      await locks.requestExclusive('official-daily-competitive:' + puzzleId, controller.signal, async () => {
          if (closed) return;
          setMessage('Opening your scorecard…');
          const client = createOfficialDailyCompetitiveHttpTransport(puzzleId);
          let winner;
          try { winner = await client.scorecard(date); }
          catch {
            if (closed) return;
            await client.bootstrap(date);
            winner = await client.scorecard(date);
          }
          if (!closed) {
            if (winner.status === 'active') setLocalBootstrap(restoreCompetitiveHintSafely(winner.bootstrap));
            setCard(winner);
          }
          await held;
        });
    }
    void play().catch(() => { if (!closed) setMessage('Your scorecard could not be opened.'); });
    return () => { closed = true; controller.abort(); release(); };
  }, [puzzleId, date, retry]);
  useCompletedEditionHistory(title, card?.status === 'completed' ? card.gameState : null);
  return <>
    {header && <DailyGameplayHeader {...header} hideHelp progressRef={setHeaderProgressTarget} />}
    {renderScorecard()}
    {header && <DailyBannerHelp>{header.howTo}</DailyBannerHelp>}
  </>;

  function renderScorecard(): JSX.Element {
    if (!card) return <section aria-live="polite"><p>{message}</p>
      {message !== 'Opening your scorecard…' && <button onClick={() => setRetry(value => value + 1)}>Reload scorecard</button>}</section>;
    const path = '/daily/editions/' + puzzleId + '?date=' + date;
    if (card.status === 'completed') {
      return <CompletedCompetitiveDailyGame key={puzzleId} card={card} path={path} title={title} />;
    }
    const bootstrap = localBootstrap ?? card.bootstrap;
    return <DailyInningGame {...(header ? { headerProgressTarget } : {})} editionTitle={title} competitiveCard={card} puzzle={card.bootstrap.puzzle}
      rulesetVersion={card.bootstrap.rulesetVersion} initialProgressionToken={bootstrap.progressionToken}
      initialHintBundle={bootstrap.hintBundle} archivePath={path}
      onCompetitiveActionFailure={() => {
        // Response loss can mean SQL already accepted the action; a retry with
        // the same stale token may conflict after signing-key rotation. The
        // scorecard read is the authority, not a guessed replay of the action.
        setCard(null);
        setLocalBootstrap(null);
        setMessage('Restoring your saved scorecard after a failed action…');
        setRetry(value => value + 1);
      }} />;
  }
}

/** The restored authoritative scorecard uses the same comparison hooks as a fresh finish. */
function CompletedCompetitiveDailyGame({ card, path, title }: {
  card: Extract<ReturnType<typeof restoreCompetitiveScorecard>, { status: 'completed' }>;
  path: string;
  title?: string | undefined;
}): JSX.Element {
  const { gameState, scorecardAnswers } = card;
  const { puzzle, rulesetVersion, points } = gameState;
  const comparison = useDailyNineCompletedComparison(createDailyNineCompletedComparisonInput({
    puzzle, rulesetVersion, points, terminalPoints: null,
  }));
  const pitchNumbers = puzzle.pitches.map(pitch => pitch.pitchNumber);
  const scorecard = useDailyNineScorecardComparisons({
    enabled: true, puzzle, rulesetVersion, requestedPitchNumbers: pitchNumbers,
    completedPitchNumbers: pitchNumbers, excludedResultId: null,
  });
  const share = createCompletedDailyShareResult(gameState, true, path)!;
  return <GameCompleteView scorecardAnswers={scorecardAnswers} shareResult={share}
    shareText={formatDailyShareText(share, officialShareHeading(puzzle, { title }))} comparison={comparison.state}
    atBatComparisons={scorecard.comparisons}
    leaderboard={{ puzzle, officialEdition: true }}
    atBatPoints={createDailyScorecardPoints(gameState.completedAtBats, rulesetVersion)} />;
}
