import React, { type JSX } from 'react';
import { connection } from 'next/server';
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
import { DailyInningGame } from './DailyInningGame';
import { DailyModeNavigation } from './DailyModeNavigation';
import { DailyFooter } from './DailyFooter';
import { isOfficialDailyEditionChooserVisible } from '../serverOfficialDailyEditionChoice';
import { isOriginalPrimaryArchiveReplayVisible } from '../serverOfficialDailyArchiveSection';
import { isOriginalPrimaryPuzzleId, originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import { OriginalPrimaryReplayHistoryMarker } from './OriginalPrimaryReplayHistoryMarker';

type DailyModePageProps = {
  rulesetVersion: DailyBootstrapRulesetVersion;
};

type DailyModeConfig = {
  modeName: 'Daily Nine' | 'Classic Inning';
  path: '/' | '/classic';
  deck: string;
};

export async function DailyModePage({ rulesetVersion }: DailyModePageProps): Promise<JSX.Element> {
  const authoritative = isAuthoritativeOriginalPrimaryReadEnabled();
  // The authoritative path must also bypass Next's Full Route Cache, not
  // merely the materialized puzzle cache. Retain legacy ISR when disabled.
  if (authoritative) await connection();
  const bootstrap = authoritative
    ? await loadCurrentDailyBootstrap(dailyRuntime, rulesetVersion)
    : await dailyRuntime.getBootstrap(getPacificDailyDateString(), rulesetVersion);
  const mode = getModeConfig(bootstrap.rulesetVersion);
  const howTo = getDailyHowToContent(bootstrap.rulesetVersion);
  const { id, puzzleDate } = bootstrap.puzzle;
  const exactPath = authoritative && mode.path === '/' && bootstrap.originalPrimarySealed === true
    && isOriginalPrimaryArchiveReplayVisible() && isOriginalPrimaryPuzzleId(puzzleDate, id)
    ? originalPrimaryReplayPath(puzzleDate, id) : undefined;

  return (
    <main className="page-shell">
      <section className="daily-card">
        <header className="daily-masthead">
          <div className="daily-brand-lockup">
            <span className="daily-brand-mark" aria-hidden="true">IB</span>
            <div>
              <p className="eyebrow">Initial Baseball</p>
              <h1>{mode.modeName}</h1>
              <p className="daily-deck">{mode.deck}</p>
            </div>
          </div>
          <div className="daily-header-tools">
            <span className="daily-edition" aria-label={`${mode.modeName} number ${bootstrap.puzzle.puzzleNumber}`}>
              {`Daily #${bootstrap.puzzle.puzzleNumber}`}
            </span>
            <DailyHowToDialog
              key={`${bootstrap.puzzle.id}:${bootstrap.rulesetVersion}`}
              content={howTo}
            />
          </div>
        </header>

        <DailyModeNavigation
          currentPath={mode.path}
          classicInningEnabled={isClassicInningEnabled()}
        />
        {mode.path === '/' && isOfficialDailyEditionChooserVisible() ? (
          <nav className="lineup-switch" aria-label="More official Daily lineups">
            <a href="/daily/editions" aria-label="Choose another official Daily puzzle">All today's lineups <span aria-hidden="true">→</span></a>
          </nav>
        ) : null}

        {exactPath && <OriginalPrimaryReplayHistoryMarker puzzleDate={puzzleDate} puzzleId={id} />}
        <DailyInningGame
          {...(exactPath === undefined ? {} : { archivePath: exactPath })}
          puzzle={bootstrap.puzzle}
          rulesetVersion={bootstrap.rulesetVersion}
          initialProgressionToken={bootstrap.progressionToken}
          initialHintBundle={bootstrap.hintBundle}
        />

        <DailyFooter createLineupAvailable={
          process.env.CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED === 'true'
            && isCustomLineupV2GameplayTransportEnabled()
        } />
      </section>
    </main>
  );
}

function getModeConfig(rulesetVersion: DailyBootstrapRulesetVersion): DailyModeConfig {
  if (rulesetVersion === CLASSIC_DAILY_RULESET_VERSION) {
    return {
      modeName: 'Classic Inning',
      path: '/classic',
      deck: 'Guess today’s lineup before three outs.',
    };
  }

  return {
    modeName: 'Daily Nine',
    path: '/',
    deck: 'Guess today’s lineup from initials.',
  };
}
