import React, { type JSX } from 'react';
import { datedMainPath } from '../officialMainNavigation';
import { originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';
import type { OfficialDailyEditionChoicePage } from '../serverOfficialDailyEditionChoice';
import { discoverPath, MAIN_LINEUP_TITLE, type DiscoverFilter } from '../officialDiscoverQuery';

import { OfficialDiscoverRows, type OfficialDiscoverRow } from './OfficialDiscoverRows';
function editionPath(id: string, date: string) {
  return `/daily/editions/${encodeURIComponent(id)}?date=${encodeURIComponent(date)}`;
}

/** One library of playable exact official occurrences, never beta copies. */
export function UnifiedOfficialDailyArchiveSection({ page, practiceAvailable, competitiveAvailable,
  today = null, current = null, officialUnavailable = false, currentUnavailable = false, discoverFilter,
}: {
  page: UnifiedArchivePage;
  practiceAvailable: boolean;
  competitiveAvailable: boolean | ((puzzleId: string) => boolean);
  today?: string | null;
  current?: OfficialDailyEditionChoicePage | null;
  officialUnavailable?: boolean;
  currentUnavailable?: boolean;
  discoverFilter?: DiscoverFilter;
}): JSX.Element {
  const rows: OfficialDiscoverRow[] = [];
  const editionStatus = (puzzleId: string) =>
    (typeof competitiveAvailable === 'function' ? competitiveAvailable(puzzleId) : competitiveAvailable)
      ? 'Scored play' : 'Practice · no competitive score';
  if (today !== null) {
    rows.push({ date: today, title: MAIN_LINEUP_TITLE, href: datedMainPath(today), status: 'Play / resume' });
    if (practiceAvailable && current?.puzzleDate === today) {
      for (const edition of current.editions) rows.push({
        date: today, title: edition.title, href: editionPath(edition.puzzleId, today), status: editionStatus(edition.puzzleId),
        identity: { puzzleId: edition.puzzleId, puzzleDate: today, puzzleNumber: edition.puzzleNumber },
      });
    }
  }
  let unavailable = false;
  for (const group of page.dates) {
    for (const entry of group.editions) {
      if (entry.kind === 'current-primary') {
        rows.push({ date: entry.puzzleDate, title: entry.title, href: datedMainPath(entry.puzzleDate), status: 'Play / resume' });
      } else if (entry.kind === 'sealed-primary') {
        rows.push({ date: entry.puzzleDate, title: MAIN_LINEUP_TITLE,
          href: originalPrimaryReplayPath(entry.puzzleDate, entry.puzzleId), status: 'Play / resume',
          identity: { puzzleId: entry.puzzleId, puzzleDate: entry.puzzleDate, puzzleNumber: entry.puzzleNumber } });
      } else if (entry.kind === 'official-secondary' && practiceAvailable) {
        rows.push({ date: entry.puzzleDate, title: entry.title,
          href: editionPath(entry.puzzleId, entry.puzzleDate), status: editionStatus(entry.puzzleId),
          identity: { puzzleId: entry.puzzleId, puzzleDate: entry.puzzleDate, puzzleNumber: entry.puzzleNumber } });
      } else { unavailable = true; }
    }
  }
  return <section className="official-library" aria-label="Official lineups">
    {rows.length > 0 ? <>
      <div className="scorebook-header scorebook-archive-grid" aria-hidden="true">
        <span>Date</span><span>Lineup</span><span>Status</span><span />
      </div>
      <OfficialDiscoverRows rows={rows} compact={discoverFilter !== undefined} />
    </> : !officialUnavailable && <p className="library-note">{discoverFilter ? 'No matching playable lineups.' : 'No playable lineups on this page.'}</p>}
    {currentUnavailable && <p role="status" className="library-note">More of today’s lineups are temporarily unavailable.</p>}
    {today !== null && current?.puzzleDate === today && current.nextCursor !== null &&
      <p><a href={`/daily/editions?afterEdition=${current.nextCursor}&cursorDate=${today}`}>More of today’s lineups →</a></p>}
    {officialUnavailable && <p role="status" className="library-note">The older official lineup list is temporarily unavailable.</p>}
    {unavailable && !officialUnavailable &&
      <p className="library-note">Some earlier lineups are not yet available to replay. Your saved scores remain in <a href="/results">My Baseball</a>.</p>}
    {page.nextCursor !== null && <p><a href={discoverFilter ? discoverPath(discoverFilter, page.nextCursor)
      : `/archive?afterDate=${encodeURIComponent(page.nextCursor.puzzleDate)}&afterEdition=${page.nextCursor.editionNumber}`}>
      {discoverFilter ? 'More lineups →' : 'Older lineups →'}</a></p>}
  </section>;
}
