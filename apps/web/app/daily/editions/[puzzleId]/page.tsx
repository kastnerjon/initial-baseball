import React, { type JSX } from 'react';
import { readReleasedOfficialDailyEdition } from '../../../serverOfficialDailyEditionCatalog';
import { isIssuanceBoundCompetitionEnabled } from '../../../officialDailyCompetitionMode';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { notFound } from 'next/navigation';
import { isOfficialDailyOccurrenceId, validateIssuedDailyCalendarDate } from '@initial-baseball/daily/official-edition-identity';
import { DailyRuntimeRequestError } from '../../../dailyRuntimeService';
import { validateOfficialDailyEditionBootstrap } from '../../../officialDailyEditionHttpTransport';
import { createServerOfficialDailyEditionRuntime } from '../../../serverOfficialDailyEditionRuntime';
import {
  getOfficialDailyEditionPlayMode,
  isOfficialDailyEditionPracticeVisible,
} from '../../../serverOfficialDailyEditionChoice';
import { CompetitiveDailyGame } from '../../../components/CompetitiveDailyGame';
import { DailyInningGame } from '../../../components/DailyInningGame';
import { DailyHowToDialog } from '../../../components/DailyHowToDialog';
import { FeaturedLineupIdentity } from '../../../components/FeaturedLineupNavigation';
import { OfficialDateHeading } from '../../../components/OfficialDateHeading';
import { readOfficialDateLineupSelector } from '../../../serverOfficialDateLineupSelector';
import { getDailyHowToContent } from '../../../dailyHowTo';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Daily Nine | Initial Baseball',
  description: 'An unlisted published official Daily Nine puzzle.',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};

/**
 * Released exact-edition shared Daily game. Scored play and practice share
 * strict server-side release gates; both remain default OFF in production.
 */
export default async function OfficialDailyPracticePage({
  params, searchParams,
}: {
  params: Promise<{ puzzleId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<JSX.Element> {
  if (!isOfficialDailyEditionPracticeVisible()) notFound();
  const { puzzleId } = await params;
  const query = await searchParams;
  if (typeof puzzleId !== 'string' || !puzzleId.startsWith('daily-ed-v1-')
      || !isOfficialDailyOccurrenceId(puzzleId.slice('daily-ed-v1-'.length))
      || Object.keys(query).length !== 1 || typeof query.date !== 'string') {
    notFound();
  }
  const date = query.date;
  try { validateIssuedDailyCalendarDate(date); } catch { notFound(); }

  const edition = await readReleasedOfficialDailyEdition(createServerSupabaseClient(), puzzleId, date);
  if (edition === null) notFound();
  const playMode = getOfficialDailyEditionPlayMode(edition);
  if (playMode === 'unavailable') notFound();
  const { title } = edition;
  const competitive = playMode === 'ranked';
  let bootstrap = null;
  if (!competitive) {
    try {
      bootstrap = validateOfficialDailyEditionBootstrap(
        await createServerOfficialDailyEditionRuntime(puzzleId).getBootstrap(date), puzzleId, date,
      );
    } catch (error) {
      if (error instanceof DailyRuntimeRequestError) notFound();
      throw error;
    }
  }
  const ruleset = bootstrap?.rulesetVersion ?? 'points-v4';
  const selector = await readOfficialDateLineupSelector(date);
  const header = {
    identity: <OfficialDateHeading puzzleDate={date}
      current={{ kind: 'named', puzzleId, title }} selector={selector} practice={!competitive} />,
    howTo: <DailyHowToDialog
      key={`${puzzleId}:${ruleset}`}
      content={getDailyHowToContent(ruleset)}
    />,
  };

  // A private operator can verify the admitted exact public destination from
  // server-rendered HTML without hydration, a new lookup endpoint or credentials.
  const featuredAdmission = isIssuanceBoundCompetitionEnabled() && edition.editionNumber >= 2
    && edition.puzzleId === puzzleId && edition.puzzleDate === date;
  return (
    <main className="page-shell"
      data-featured-admission={featuredAdmission ? 'named' : undefined}
      data-featured-puzzle-id={featuredAdmission ? puzzleId : undefined}
      data-featured-puzzle-date={featuredAdmission ? date : undefined}
      data-featured-play-mode={featuredAdmission ? playMode : undefined}>
      <FeaturedLineupIdentity kind="named" puzzleId={puzzleId} puzzleDate={date} path={'/daily/editions/' + puzzleId} />
      <section className="daily-card">
        {bootstrap === null ? <CompetitiveDailyGame header={header} title={title} key={puzzleId + date} puzzleId={puzzleId} date={date} />
          : <DailyInningGame header={header} key={bootstrap.puzzle.id}
          puzzle={bootstrap.puzzle} rulesetVersion={bootstrap.rulesetVersion}
          initialProgressionToken={bootstrap.progressionToken}
          initialHintBundle={bootstrap.hintBundle}
          archivePath={`/daily/editions/${puzzleId}?date=${date}`}
          editionTitle={title}
          officialEditionPractice
        />}
      </section>
    </main>
  );
}
