import React, { type JSX } from 'react';
import { originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import type { UnifiedArchiveEntry, UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';

const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
function dateLabel(date: string) { return dateFormat.format(new Date(date + 'T00:00:00Z')); }
function title(entry: UnifiedArchiveEntry) {
  return entry.kind === 'official-secondary' ? entry.title : 'Daily #' + entry.puzzleNumber;
}
function ArchiveColumns() {
  return <div className="scorebook-header scorebook-archive-grid" aria-hidden="true">
    <span>Date</span><span>Lineup</span><span>Status</span><span />
  </div>;
}

/** Keep the catalog and cursor intact; only reorganize its already-admitted display rows. */
export function UnifiedOfficialDailyArchiveSection({ page, practiceAvailable, competitiveAvailable }: {
  page: UnifiedArchivePage;
  practiceAvailable: boolean;
  competitiveAvailable: boolean;
}): JSX.Element {
  const isPlayable = (entry: UnifiedArchiveEntry) => entry.kind === 'sealed-primary'
    || (entry.kind === 'official-secondary' && practiceAvailable);
  const entries = page.dates.flatMap(group => group.editions);
  const playable = entries.filter(isPlayable);
  const unavailable = entries.filter(entry => !isPlayable(entry));
  return (
    <section className="official-library" aria-label="Official Daily archive">
      <h2>Official Daily editions</h2>
      {entries.length === 0 ? (
        <p className="library-empty">No earlier official editions have been issued yet.</p>
      ) : playable.length === 0 ? (
        <p className="library-empty">No replayable official lineups on this page yet. Try the Archive beta below.</p>
      ) : (
        <>
          <p className="library-note">Pick a past lineup and play again.</p>
          <ArchiveColumns />
          <ul className="scorebook-list" aria-label="Playable official lineups">
            {playable.map(edition => {
              const href = edition.kind === 'sealed-primary'
                ? originalPrimaryReplayPath(edition.puzzleDate, edition.puzzleId)
                : edition.kind === 'official-secondary'
                  ? `/daily/editions/${encodeURIComponent(edition.puzzleId)}?date=${encodeURIComponent(edition.puzzleDate)}` : null;
              if (href === null) return null;
              return <li key={`${edition.puzzleDate}:${edition.editionNumber}`}>
                <a className="scorebook-row scorebook-archive-grid" href={href}>
                  <time className="scorebook-date" dateTime={edition.puzzleDate}>{dateLabel(edition.puzzleDate)}</time>
                  <span className="scorebook-name"><strong title={title(edition)}>{title(edition)}</strong>
                    <small>{edition.kind === 'sealed-primary' ? 'Original scores' : competitiveAvailable
                      ? 'Scored play' : 'Practice · no competitive score'}</small></span>
                  <span className="scorebook-status">Play / resume</span><span aria-hidden="true">›</span>
                </a>
              </li>;
            })}
          </ul>
        </>
      )}
      {unavailable.length > 0 && <details className="game-disclosure">
        <summary>Earlier lineups not available to replay ({unavailable.length} on this page)</summary>
        <div className="scorebook-disclosure-content">
          <p className="library-note">Original historical scores are preserved. These lineups cannot currently be replayed.</p>
          <ArchiveColumns />
          <ul className="scorebook-list" aria-label="Unavailable official lineups">
            {unavailable.map(edition => <li key={`${edition.puzzleDate}:${edition.editionNumber}`}>
              <div className="scorebook-row scorebook-archive-grid">
                <time className="scorebook-date" dateTime={edition.puzzleDate}>{dateLabel(edition.puzzleDate)}</time>
                <span className="scorebook-name"><strong title={title(edition)}>{title(edition)}</strong></span>
                <span className="scorebook-status scorebook-muted">
                  <span className="sr-only">{edition.kind === 'legacy-primary' ? 'Historical replay unavailable' : 'Practice replay unavailable'}</span>
                  <span aria-hidden="true">Unavailable</span>
                </span><span />
              </div>
            </li>)}
          </ul>
        </div>
      </details>}
      {page.nextCursor === null ? null : (
        <p><a href={`/archive?afterDate=${encodeURIComponent(page.nextCursor.puzzleDate)}&afterEdition=${page.nextCursor.editionNumber}`}>
          Older official editions →
        </a></p>
      )}
    </section>
  );
}
