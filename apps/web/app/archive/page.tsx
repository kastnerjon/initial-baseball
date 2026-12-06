import React, { type JSX } from 'react';
import { listAvailableArchiveBetaPuzzles } from '../serverArchiveBetaRuntime';
import { isOfficialDailyArchiveVisible } from '../serverOfficialDailyArchiveSection';
import {
  isOfficialDailyEditionCompetitiveVisible, isOfficialDailyEditionPracticeVisible,
} from '../serverOfficialDailyEditionChoice';
import { getPacificDailyDateString } from '../getPacificDailyDateString';
import { readPrivateOfficialDiscover } from '../serverUnifiedOfficialDailyArchiveSection';
import { discoverMainMatches, discoverPath, OFFICIAL_DISCOVER_START, parseDiscoverFilter, type DiscoverFilter } from '../officialDiscoverQuery';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
import { ArchiveLocalResults } from './ArchiveLocalResults';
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
    filter = parseDiscoverFilter(query);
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
  return (
    <main className="page-shell">
      <section className="daily-card player-library">
        <header className="library-heading">
          <h1>Discover</h1>
        </header>
        <nav aria-label="Lineup categories"><strong>Official</strong></nav>
        <form action="/archive" method="get" aria-label="Search official lineups">
          <label>Lineup title <input name="q" type="search" maxLength={80} defaultValue={filter.title ?? ''} /></label>
          <label>Date <input name="date" type="date" min={OFFICIAL_DISCOVER_START} max={today} defaultValue={filter.date ?? ''} /></label>
          <label>Sort <select name="sort" defaultValue={filter.order}>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
          </select></label>
          <button type="submit">Search</button> <a href="/archive">Clear</a>
        </form>
        {invalid && <p role="status" className="library-note">Invalid search. Please clear the filters and try again.</p>}
        {!invalid && <UnifiedOfficialDailyArchiveSection
          page={official ?? { dates: [], nextCursor: null }}
          practiceAvailable={isOfficialDailyEditionPracticeVisible()}
          competitiveAvailable={isOfficialDailyEditionCompetitiveVisible()}
          today={unavailable && firstPage && discoverMainMatches(filter, today) ? today : null}
          officialUnavailable={unavailable}
          discoverFilter={filter}
        />}
        <p className="library-note">Discover includes playable official lineups from December 6 onward. Earlier saved scores remain in <a href="/results">My Baseball</a>.</p>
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
