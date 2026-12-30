import { latestDailyReplay } from '../serverDailyGapReplay';
import { MissingPreparedDaily } from '../missingPreparedDaily';
import { AccountLineupGate } from './AccountLineupGate';
import { lineupOpenNeedsAccountVerification } from '../serverLineupOpenHint';
import { isPrimarySignedCohort } from '../primarySignedCohort';
import React, { type JSX } from 'react';
import { connection } from 'next/server';
import { notFound, redirect } from 'next/navigation';
import { discoverPath, MAIN_LINEUP_TITLE } from '../officialDiscoverQuery';
import { CLASSIC_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import type { DailyBootstrapRulesetVersion } from '../dailyRuntimeContracts';
import { isClassicInningEnabled } from '../gameAvailability';
import { isCustomLineupV2GameplayTransportEnabled } from '../serverCustomLineupV2GameplayHttp';
import { getPacificDailyDateString } from '../getPacificDailyDateString';
import { loadCurrentDailyBootstrap } from '../currentDailyBootstrap';
import { isAuthoritativeOriginalPrimaryReadEnabled } from '../originalPrimaryReadAvailability';
import { dailyRuntime } from '../serverCanonicalRuntime';
import { getDailyHowToContent } from '../dailyHowTo';
import { DailyHowToDialog } from './DailyHowToDialog';
import { FeaturedLineupIdentity } from './FeaturedLineupNavigation';
import { DailyInningGame } from './DailyInningGame';
import { DailyModeNavigation } from './DailyModeNavigation';
import { DailyFooter } from './DailyFooter';
import { OfficialDateHeading } from './OfficialDateHeading';
import { readOfficialDateLineupSelector } from '../serverOfficialDateLineupSelector';
import { isOfficialDailyEditionChooserVisible } from '../serverOfficialDailyEditionChoice';
import { isOfficialDailyArchiveVisible, isOriginalPrimaryArchiveReplayVisible } from '../serverOfficialDailyArchiveSection';
import { isOriginalPrimaryPuzzleId, originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import { OriginalPrimaryReplayHistoryMarker } from './OriginalPrimaryReplayHistoryMarker';

type DailyModePageProps = {
  rulesetVersion: DailyBootstrapRulesetVersion;
  requestedDate?: string;
};

type DailyModeConfig = {
  modeName: 'Daily Nine' | 'Classic Inning';
  path: '/' | '/classic';
};

export async function DailyModePage({ rulesetVersion, requestedDate }: DailyModePageProps): Promise<JSX.Element> {
  const authoritative = isAuthoritativeOriginalPrimaryReadEnabled();
  const chooser = rulesetVersion !== CLASSIC_DAILY_RULESET_VERSION && isOfficialDailyEditionChooserVisible();
  // The authoritative path must also bypass Next's Full Route Cache, not
  // merely the materialized puzzle cache. Preserve request-time rendering under
  // the existing chooser rollout policy; retain legacy ISR when both are disabled.
  if (authoritative || chooser || requestedDate !== undefined) await connection();
  if (requestedDate !== undefined && requestedDate !== getPacificDailyDateString()) await redirectDatedMain(requestedDate);
  const bootstrap = authoritative
    ? await loadCurrentDailyBootstrap(dailyRuntime, rulesetVersion).catch((error: unknown) => {
      if (error instanceof MissingPreparedDaily && rulesetVersion !== CLASSIC_DAILY_RULESET_VERSION) return error;
      throw error;
    })
    : await dailyRuntime.getBootstrap(getPacificDailyDateString(), rulesetVersion);
  if (bootstrap instanceof MissingPreparedDaily) {
    if (requestedDate !== undefined && requestedDate !== bootstrap.day) await redirectDatedMain(requestedDate);
    const replay = await latestDailyReplay(bootstrap.day);
    return <main className="page-shell" data-missing-primary={bootstrap.day}>
      <section className="daily-card player-library daily-gap">
        <header className="library-heading"><h1>Daily Nine</h1></header>
        <p>Today’s lineup isn’t ready yet. Please check back soon.</p>
        {replay && <p><a href={replay.path}>Play Daily Nine from {replay.date}</a></p>}
        <p><a href="/">Check again</a></p>
        {isOfficialDailyArchiveVisible() && <a href="/archive">Browse earlier lineups</a>}
      </section>
    </main>;
  }
  const mode = getModeConfig(bootstrap.rulesetVersion);
  const howTo = getDailyHowToContent(bootstrap.rulesetVersion);
  const { id, puzzleDate } = bootstrap.puzzle;
  // Bootstrap may cross Pacific midnight while the request is in flight.
  if (requestedDate !== undefined && puzzleDate !== requestedDate) await redirectDatedMain(requestedDate);
  const exactPath = authoritative && mode.path === '/' && bootstrap.originalPrimarySealed === true
    && isOriginalPrimaryArchiveReplayVisible() && isOriginalPrimaryPuzzleId(puzzleDate, id)
    ? originalPrimaryReplayPath(puzzleDate, id) : undefined;

  const signedCompletion = isPrimarySignedCohort({ puzzleId: bootstrap.puzzle.id,
    puzzleDate: bootstrap.puzzle.puzzleDate, rulesetVersion: bootstrap.rulesetVersion });
  const header = {
    deferScoresDuringTutorial: mode.path === '/',
    identity: mode.path === '/' ? <OfficialDateHeading puzzleDate={puzzleDate}
      title={MAIN_LINEUP_TITLE} primary />
      : <h1>Classic Inning #{bootstrap.puzzle.puzzleNumber}</h1>,
    howTo: <DailyHowToDialog
      key={`${bootstrap.puzzle.id}:${bootstrap.rulesetVersion}`}
      content={howTo}
    />,
  };

  return (
    <main className="page-shell">
      {mode.path === '/' && <FeaturedLineupIdentity kind="today" puzzleId={id} puzzleDate={puzzleDate} path="/" />}
      <section className="daily-card">

        <DailyModeNavigation
          currentPath={mode.path}
          classicInningEnabled={isClassicInningEnabled()}
        />
        {exactPath && <OriginalPrimaryReplayHistoryMarker puzzleDate={puzzleDate} puzzleId={id} />}
        {signedCompletion ? <AccountLineupGate key={puzzleDate + ':' + bootstrap.puzzle.id} lineupId={bootstrap.puzzle.id} restoreCompleted
          initiallyGuest={!(await lineupOpenNeedsAccountVerification())}>
          <DailyInningGame header={header} signedCompletion={signedCompletion}
          {...(exactPath === undefined ? {} : { archivePath: exactPath })}
          puzzle={bootstrap.puzzle}
          rulesetVersion={bootstrap.rulesetVersion}
          initialProgressionToken={bootstrap.progressionToken}
          initialHintBundle={bootstrap.hintBundle}
        />
        </AccountLineupGate> : <DailyInningGame header={header} signedCompletion={signedCompletion}
          {...(exactPath === undefined ? {} : { archivePath: exactPath })}
          puzzle={bootstrap.puzzle}
          rulesetVersion={bootstrap.rulesetVersion}
          initialProgressionToken={bootstrap.progressionToken}
          initialHintBundle={bootstrap.hintBundle}
        />}

        {mode.path === '/classic' && <DailyFooter createLineupAvailable={
          process.env.CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED === 'true'
            && isCustomLineupV2GameplayTransportEnabled()
        } />}
      </section>
    </main>
  );
}

function getModeConfig(rulesetVersion: DailyBootstrapRulesetVersion): DailyModeConfig {
  if (rulesetVersion === CLASSIC_DAILY_RULESET_VERSION) {
    return {
      modeName: 'Classic Inning',
      path: '/classic',
    };
  }

  return {
    modeName: 'Daily Nine',
    path: '/',
  };
}

/** A dated link never silently opens a different day's main. */
async function redirectDatedMain(date: string): Promise<never> {
  if (date >= getPacificDailyDateString()) notFound();
  if (!isOfficialDailyArchiveVisible()) notFound();
  const selector = await readOfficialDateLineupSelector(date);
  const main = selector?.puzzleDate === date ? selector.choices.find(choice => choice.kind === 'main' && choice.puzzleId !== null) : undefined;
  if (main && isOriginalPrimaryPuzzleId(date, main.puzzleId)) redirect(originalPrimaryReplayPath(date, main.puzzleId));
  // No verified receipt (or unavailable optional metadata): keep the date visible.
  redirect(discoverPath({ order: 'newest', date }));
}
