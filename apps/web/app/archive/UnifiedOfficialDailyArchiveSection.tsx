import React, { type JSX } from 'react';
import { primaryLineupTitle } from '../officialLineupDisplay';
import { datedMainPath } from '../officialMainNavigation';
import { originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
import type { OfficialDailyCatalogEdition } from '../serverOfficialDailyEditionCatalog';
import type { OfficialDailyEditionChoicePage } from '../serverOfficialDailyEditionChoice';
import { discoverPath, type DiscoverFilter } from '../officialDiscoverQuery';

import type { DiscoverMetricsPage } from './discoverTableModel';
import type { ProgressFilter } from './DiscoverStatus';
import { AllLineups } from './AllLineups';
import { OfficialDiscoverRows, type OfficialDiscoverRow } from './OfficialDiscoverRows';
type EditionEligibility = Pick<OfficialDailyCatalogEdition, 'puzzleId' | 'competitionMode'>;
function editionPath(id: string, date: string) {
  return `/daily/editions/${encodeURIComponent(id)}?date=${encodeURIComponent(date)}`;
}

/** One library of playable exact official occurrences, never beta copies. */
export function UnifiedOfficialDailyArchiveSection({ mixed, progressFilter, display, page, practiceAvailable, competitiveAvailable,
  today = null, current = null, officialUnavailable = false, currentUnavailable = false, discoverFilter, metrics, paginated = false,
}: {
  progressFilter?: ProgressFilter;
  mixed?: { afterDate: string | null } | undefined;
  display?: Readonly<{ today: string; earliest: string; strip?: boolean; month?: string; day?:string|undefined }> | undefined;
  page: UnifiedArchivePage;
  practiceAvailable: boolean;
  competitiveAvailable: boolean | ((edition: EditionEligibility) => 'ranked' | 'practice' | 'unavailable');
  today?: string | null;
  current?: OfficialDailyEditionChoicePage | null;
  officialUnavailable?: boolean;
  currentUnavailable?: boolean;
  discoverFilter?: DiscoverFilter;
  metrics?: DiscoverMetricsPage | undefined;
  paginated?: boolean;
}): JSX.Element {
  const rows: OfficialDiscoverRow[] = [];
  const editionStatus = (edition: EditionEligibility) => {
    const mode = typeof competitiveAvailable === 'function' ? competitiveAvailable(edition)
      : competitiveAvailable ? 'ranked' : 'practice';
    if (mode === 'unavailable') return null;
    return mode === 'ranked' ? 'Scored play' : 'Practice · no competitive score';
  };
  let unavailable = false;
  if (today !== null) {
    rows.push({ date: today, title: primaryLineupTitle(today), href: datedMainPath(today), status: 'Play / resume' });
    if (practiceAvailable && current?.puzzleDate === today) {
      for (const edition of current.editions) {
        const status = editionStatus(edition);
        if (status === null) {
          unavailable = true;
          continue;
        }
        rows.push({ date: today, title: edition.title, href: editionPath(edition.puzzleId, today), status,
          identity: { puzzleId: edition.puzzleId, puzzleDate: today, puzzleNumber: edition.puzzleNumber } });
      }
    }
  }
  for (const group of page.dates) {
    for (const entry of group.editions) {
      if (entry.kind === 'current-primary') {
        rows.push({ date: entry.puzzleDate, title: primaryLineupTitle(entry.puzzleDate,entry.title), href: datedMainPath(entry.puzzleDate), status: 'Play / resume',
          ...(metrics?.currentIdentity ? { identity: metrics.currentIdentity } : {}) });
      } else if (entry.kind === 'sealed-primary') {
        rows.push({ date: entry.puzzleDate, title: primaryLineupTitle(entry.puzzleDate),
          href: originalPrimaryReplayPath(entry.puzzleDate, entry.puzzleId), status: 'Play / resume',
          identity: { puzzleId: entry.puzzleId, puzzleDate: entry.puzzleDate, puzzleNumber: entry.puzzleNumber } });
      } else if (entry.kind === 'official-secondary' && practiceAvailable) {
        const status = editionStatus(entry);
        if (status === null) {
          unavailable = true;
          continue;
        }
        rows.push({ date: entry.puzzleDate, title: entry.title,
          href: editionPath(entry.puzzleId, entry.puzzleDate), status,
          identity: { puzzleId: entry.puzzleId, puzzleDate: entry.puzzleDate, puzzleNumber: entry.puzzleNumber } });
      } else { unavailable = true; }
    }
  }
  // Discover is the ranked library; keep legacy practice direct links and history intact.
  const visibleRows = discoverFilter === undefined ? rows : rows.filter(row => row.status !== 'Practice · no competitive score');
  const all = !!mixed && !!discoverFilter;
  return <section className="official-library" aria-label={all ? 'All lineups' : 'Official lineups'}>
    {progressFilter && discoverFilter && !officialUnavailable ?
      <AllLineups key={JSON.stringify([progressFilter,discoverFilter,all])}
        rows={visibleRows} filter={discoverFilter} metrics={metrics?.byPuzzleId}
        progressFilter={progressFilter} officialOnly={!all} afterDate={null} throughDate={null} />
    : all && !officialUnavailable ? <AllLineups rows={visibleRows} filter={discoverFilter} metrics={metrics?.byPuzzleId}
      afterDate={mixed.afterDate} throughDate={page.nextCursor?.puzzleDate ?? null} />
    : visibleRows.length > 0 || display?.month ? <>
      {discoverFilter === undefined && <div className="scorebook-header scorebook-archive-grid" aria-hidden="true">
        <span>Date</span><span>Lineup</span><span>Status</span><span />
      </div>}
      <OfficialDiscoverRows display={display} rows={visibleRows} compact={discoverFilter !== undefined} metrics={metrics?.byPuzzleId}
        dateOrder={discoverFilter?.order} dateSortHref={discoverFilter ? discoverPath({ ...discoverFilter, order: discoverFilter.order === 'newest' ? 'oldest' : 'newest' }) : undefined}
        hasMore={paginated || page.nextCursor !== null} />
    </> : !officialUnavailable && <p className="library-note">{discoverFilter ? 'No matching playable lineups.' : 'No playable lineups on this page.'}</p>}
    {currentUnavailable && <p role="status" className="library-note">More of today’s lineups are temporarily unavailable.</p>}
    {today !== null && current?.puzzleDate === today && current.nextCursor !== null &&
      <p><a href={`/daily/editions?afterEdition=${current.nextCursor}&cursorDate=${today}`}>More of today’s lineups →</a></p>}
    {officialUnavailable && <p role="status" className="library-note">The older official lineup list is temporarily unavailable.
      {all && <> <a href="/archive?tab=community">Browse Community</a></>}</p>}
    {unavailable && !officialUnavailable &&
      <p className="library-note">Some earlier lineups are not yet available to replay. Your saved scores remain in <a href="/results">My Games</a>.</p>}
    {page.nextCursor !== null && <p><a href={discoverFilter ? discoverPath(discoverFilter, page.nextCursor, all)
      : `/archive?afterDate=${encodeURIComponent(page.nextCursor.puzzleDate)}&afterEdition=${page.nextCursor.editionNumber}`}>
      {discoverFilter ? 'More lineups →' : 'Older lineups →'}</a></p>}
  </section>;
}
