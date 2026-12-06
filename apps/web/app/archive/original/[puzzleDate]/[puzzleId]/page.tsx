import React, { type JSX } from 'react';
import { notFound } from 'next/navigation';
import { loadOriginalPrimaryReplayBootstrap } from '../../../../serverOriginalPrimaryReplay';
import { originalPrimaryReplayPath } from '../../../../originalPrimaryReplayIdentity';
import { DailyInningGame } from '../../../../components/DailyInningGame';
import { OriginalPrimaryReplayHistoryMarker } from '../../../../components/OriginalPrimaryReplayHistoryMarker';
import { DailyHowToDialog } from '../../../../components/DailyHowToDialog';
import { getDailyHowToContent } from '../../../../dailyHowTo';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Daily Nine | Initial Baseball',
  robots: { index: false, follow: false, nocache: true },
};

export default async function OriginalPrimaryReplayPage({ params }: {
  params: Promise<{ puzzleDate: string; puzzleId: string }>;
}): Promise<JSX.Element> {
  const { puzzleDate, puzzleId } = await params;
  const bootstrap = await loadOriginalPrimaryReplayBootstrap(puzzleDate, puzzleId);
  if (!bootstrap) notFound();
  return (
    <main className="page-shell">
      <section className="daily-card">
        <header className="daily-masthead daily-masthead-compact">
          <div className="compact-puzzle-identity">
            <h1>Daily #{bootstrap.puzzle.puzzleNumber}</h1>
            <p className="compact-puzzle-meta">{puzzleDate}</p>
          </div>
          <DailyHowToDialog key={puzzleId + ':' + bootstrap.rulesetVersion}
            content={getDailyHowToContent(bootstrap.rulesetVersion)} />
        </header>
        <OriginalPrimaryReplayHistoryMarker puzzleDate={puzzleDate} puzzleId={puzzleId} />
        <DailyInningGame key={puzzleId} puzzle={bootstrap.puzzle} rulesetVersion={bootstrap.rulesetVersion}
          initialProgressionToken={bootstrap.progressionToken} initialHintBundle={bootstrap.hintBundle}
          archivePath={originalPrimaryReplayPath(puzzleDate, puzzleId)} />
      </section>
    </main>
  );
}
