import { MAIN_LINEUP_TITLE } from '../../../../officialDiscoverQuery';
import React, { type JSX } from 'react';
import { notFound } from 'next/navigation';
import { loadOriginalPrimaryReplayBootstrap } from '../../../../serverOriginalPrimaryReplay';
import { originalPrimaryReplayPath } from '../../../../originalPrimaryReplayIdentity';
import { getPacificDailyDateString } from '../../../../getPacificDailyDateString';
import { DailyInningGame } from '../../../../components/DailyInningGame';
import { OriginalPrimaryGame } from '../../../../components/OriginalPrimaryGame';
import { originalPrimaryAttemptUiEnabled } from '../../../../originalPrimaryAttemptAvailability';
import { OriginalPrimaryReplayHistoryMarker } from '../../../../components/OriginalPrimaryReplayHistoryMarker';
import { DailyHowToDialog } from '../../../../components/DailyHowToDialog';
import { FeaturedLineupIdentity } from '../../../../components/FeaturedLineupNavigation';
import { OfficialDateHeading } from '../../../../components/OfficialDateHeading';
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
  const header = {
    identity: <OfficialDateHeading puzzleDate={puzzleDate}
      title={MAIN_LINEUP_TITLE} primary />,
    howTo: <DailyHowToDialog key={puzzleId + ':' + bootstrap.rulesetVersion}
      content={getDailyHowToContent(bootstrap.rulesetVersion)} />,
  };

  // Only a past replay that passed the full authoritative application decoder
  // can establish a featured-target preflight. Today's primary remains implicit.
  const featuredAdmission = puzzleDate < getPacificDailyDateString()
    && bootstrap.puzzle.id === puzzleId && bootstrap.puzzle.puzzleDate === puzzleDate;
  return (
    <main className="page-shell"
      data-featured-admission={featuredAdmission ? 'original-primary' : undefined}
      data-featured-puzzle-id={featuredAdmission ? puzzleId : undefined}
      data-featured-puzzle-date={featuredAdmission ? puzzleDate : undefined}
      data-featured-play-mode={featuredAdmission ? 'original' : undefined}>
      <FeaturedLineupIdentity kind="original-primary" puzzleId={puzzleId} puzzleDate={puzzleDate} path={originalPrimaryReplayPath(puzzleDate, puzzleId)} />
      <section className="daily-card">
        <OriginalPrimaryReplayHistoryMarker puzzleDate={puzzleDate} puzzleId={puzzleId} />
        {originalPrimaryAttemptUiEnabled(puzzleDate) && bootstrap.rulesetVersion === 'points-v4'
          ? <OriginalPrimaryGame key={puzzleId} header={header} legacy={bootstrap}
            archivePath={originalPrimaryReplayPath(puzzleDate,puzzleId)} newStarts={false}/>
          : <DailyInningGame header={header} key={puzzleId} puzzle={bootstrap.puzzle} rulesetVersion={bootstrap.rulesetVersion}
          initialProgressionToken={bootstrap.progressionToken} initialHintBundle={bootstrap.hintBundle}
          archivePath={originalPrimaryReplayPath(puzzleDate, puzzleId)} />}
      </section>
    </main>
  );
}
