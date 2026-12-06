import React, { type JSX } from 'react';
import { listAvailableArchiveBetaPuzzles } from '../serverArchiveBetaRuntime';
import { isOfficialDailyArchiveVisible } from '../serverOfficialDailyArchiveSection';
import {
  isOfficialDailyEditionCompetitiveVisible, isOfficialDailyEditionPracticeVisible,
  isOfficialDailyEditionChooserVisible, readCurrentOfficialDailyEditionChoice,
} from '../serverOfficialDailyEditionChoice';
import { getPacificDailyDateString } from '../getPacificDailyDateString';
import { readPrivateUnifiedOfficialDailyArchive } from '../serverUnifiedOfficialDailyArchiveSection';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
import type { OfficialDailyEditionChoicePage } from '../serverOfficialDailyEditionChoice';
import { ArchiveLocalResults } from './ArchiveLocalResults';
import { UnifiedOfficialDailyArchiveSection } from './UnifiedOfficialDailyArchiveSection';

export const dynamic = 'force-dynamic';

type ArchivePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Discover is one official library. Retain the old beta list only for the
 * existing gated-off rollback path; direct beta links/results are untouched. */
export default async function ArchivePage({ searchParams }: ArchivePageProps): Promise<JSX.Element> {
  if (!isOfficialDailyArchiveVisible()) return <LegacyBetaLibrary />;
  const now = new Date();
  const query = await searchParams;
  const firstPage = query.afterDate === undefined && query.afterEdition === undefined;
  const today = firstPage ? getPacificDailyDateString(now) : null;
  let official: UnifiedArchivePage | null = null;
  let current: OfficialDailyEditionChoicePage | null = null;
  let officialUnavailable = false;
  let currentUnavailable = false;
  await Promise.all([
    (async () => {
      try {
        official = await readPrivateUnifiedOfficialDailyArchive({
          ...(query.afterDate === undefined ? {} : { afterDate: query.afterDate }),
          ...(query.afterEdition === undefined ? {} : { afterEdition: query.afterEdition }),
        }, { now });
      } catch (error) {
        const fault = error instanceof Error ? error as Error & { kind?: unknown } : null;
        const known = fault && ['UnifiedDailyArchiveError', 'OfficialDailyCatalogError',
          'LegacyPrimaryArchiveError'].includes(fault.name);
        const kind = known && (fault.kind === 'invalid' || fault.kind === 'unavailable') ? fault.kind : 'unknown';
        console.error('official-daily-archive-read-failed', { kind });
        officialUnavailable = true;
      }
    })(),
    (async () => {
      if (!firstPage || !isOfficialDailyEditionChooserVisible()) return;
      try { current = await readCurrentOfficialDailyEditionChoice({}, { now }); }
      catch { currentUnavailable = true; }
    })(),
  ]);
  return (
    <main className="page-shell">
      <section className="daily-card player-library">
        <header className="library-heading">
          <h1>Discover</h1>
        </header>
        <nav aria-label="Lineup categories"><strong>Official</strong></nav>
        <UnifiedOfficialDailyArchiveSection
          page={official ?? { dates: [], nextCursor: null }}
          practiceAvailable={isOfficialDailyEditionPracticeVisible()}
          competitiveAvailable={isOfficialDailyEditionCompetitiveVisible()}
          today={today}
          current={current}
          firstPage={firstPage}
          officialUnavailable={officialUnavailable}
          currentUnavailable={currentUnavailable}
        />
        {!firstPage && <p><a href="/archive">Back to newest lineups</a></p>}
      </section>
    </main>
  );
}

async function LegacyBetaLibrary(): Promise<JSX.Element> {
  let puzzles: Awaited<ReturnType<typeof listAvailableArchiveBetaPuzzles>> | null = null;
  try { puzzles = await listAvailableArchiveBetaPuzzles(); }
  catch { console.error('archive-beta-read-failed'); }
  return <main className="page-shell"><section className="daily-card player-library">
    <header className="library-heading"><p className="eyebrow">Archive beta</p><h1>Play an earlier lineup</h1></header>
    <p className="library-note">Extra lineups to play anytime. Separate scores from the original Daily puzzles.</p>
    {puzzles === null ? <p>The Archive beta is temporarily unavailable.</p> : puzzles.length === 0
      ? <p>No archive puzzles have been issued yet.</p>
      : <ArchiveLocalResults puzzles={puzzles.map(puzzle => ({ dailyNumber: puzzle.dailyNumber, puzzleDate: puzzle.puzzleDate }))} />}
    {puzzles !== null && puzzles.length >= 60 ? <p className="library-note">Showing up to 60 most recent issued puzzles.</p> : null}
    <p><a href="/">Back to today’s Daily</a> · <a href="/results">My Results</a></p>
  </section></main>;
}
