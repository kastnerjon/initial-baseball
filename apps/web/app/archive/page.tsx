import React, { type JSX } from 'react';
import { listAvailableArchiveBetaPuzzles } from '../serverArchiveBetaRuntime';
import { isOfficialDailyArchiveVisible } from '../serverOfficialDailyArchiveSection';
import {
  getOfficialDailyEditionPlayMode, isOfficialDailyEditionPracticeVisible,
} from '../serverOfficialDailyEditionChoice';
import { getPacificDailyDateString } from '../getPacificDailyDateString';
import { readPrivateOfficialDiscover } from '../serverUnifiedOfficialDailyArchiveSection';
import { discoverMainMatches, discoverPath, parseDiscoverFilter, type DiscoverFilter } from '../officialDiscoverQuery';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
import { ArchiveLocalResults } from './ArchiveLocalResults';
import { DiscoverSearchControls } from './DiscoverSearchControls';
import { readDiscoverMetrics } from './serverDiscoverMetrics';
import { UnifiedOfficialDailyArchiveSection } from './UnifiedOfficialDailyArchiveSection';

export const dynamic = 'force-dynamic';

type ArchivePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Discover is one official library. Retain the old beta list only for the
 * existing gated-off rollback path; direct beta links/results are untouched. */
export default async function ArchivePage({ searchParams }: ArchivePageProps): Promise<JSX.Element> {
  if (!isOfficialDailyArchiveVisible()) return LegacyBetaLibrary();
  const now = new Date();
  const query = await searchParams;
  const firstPage = query.afterDate === undefined && query.afterEdition === undefined;
  const today = getPacificDailyDateString(now);
  let filter: DiscoverFilter = { order: 'newest' };
  let official: UnifiedArchivePage | null = null;
  let unavailable = false;
  let invalid = false;
  try {
    filter = parseDiscoverFilter(query, today);
    official = await readPrivateOfficialDiscover(query, { now });
  } catch (error) {
    const fault = error instanceof Error ? error as Error & { kind?: unknown } : null;
    const known = fault && ['DiscoverQueryError', 'UnifiedDailyArchiveError', 'OfficialDailyCatalogError',
      'LegacyPrimaryArchiveError'].includes(fault.name);
    const kind = known && (fault.kind === 'invalid' || fault.kind === 'unavailable') ? fault.kind : 'unknown';
    invalid = kind === 'invalid';
    unavailable = !invalid;
    console.error('official-daily-archive-read-failed', { kind });
  }
  const metrics = official === null ? undefined : await readDiscoverMetrics(official);
  return (
    <main className="page-shell">
      <section className="daily-card player-library official-discover">
        <header className="library-heading">
          <h1>Discover</h1>
        </header>
        <DiscoverSearchControls initialText={filter.title ?? filter.date ?? ''}
          initialOrder={filter.order} initialLiteralTitle={filter.title !== undefined} fixedDate={filter.title && filter.date ? filter.date : undefined} />
        {invalid && <p role="status" className="library-note">Invalid search. <a className="discover-reset" href="/archive">Clear filters</a> and try again.</p>}
        {!invalid && <UnifiedOfficialDailyArchiveSection
          page={official ?? { dates: [], nextCursor: null }}
          practiceAvailable={isOfficialDailyEditionPracticeVisible()}
          competitiveAvailable={getOfficialDailyEditionPlayMode}
          today={unavailable && firstPage && discoverMainMatches(filter, today) ? today : null}
          officialUnavailable={unavailable}
          discoverFilter={filter}
          metrics={metrics}
          paginated={!firstPage}
        />}
        {!firstPage && <p><a href={discoverPath(filter)}>Back to first page</a></p>}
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
