import React, { type JSX } from 'react';
import { notFound } from 'next/navigation';
import { loadOriginalPrimaryReplayBootstrap } from '../../../../serverOriginalPrimaryReplay';
import { originalPrimaryReplayPath } from '../../../../originalPrimaryReplayIdentity';
import { DailyInningGame } from '../../../../components/DailyInningGame';
import { OriginalPrimaryReplayHistoryMarker } from '../../../../components/OriginalPrimaryReplayHistoryMarker';
import { DailyHowToDialog } from '../../../../components/DailyHowToDialog';
import { OfficialDateHeading } from '../../../../components/OfficialDateHeading';
import { readOfficialDateLineupSelector } from '../../../../serverOfficialDateLineupSelector';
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
  const selector = await readOfficialDateLineupSelector(puzzleDate);
  return (
    <main className="page-shell">
      <section className="daily-card">
        <header className="daily-masthead daily-masthead-compact">
          <OfficialDateHeading puzzleDate={puzzleDate} current={{ kind: 'main', puzzleId, title: 'Main lineup' }}
            selector={selector} />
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
