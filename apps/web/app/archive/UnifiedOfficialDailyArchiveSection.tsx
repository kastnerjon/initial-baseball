import React, { type JSX } from 'react';
import { originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import type { UnifiedArchiveEntry, UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';

const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
function dateLabel(date: string) { return dateFormat.format(new Date(date + 'T00:00:00Z')); }
function title(entry: UnifiedArchiveEntry) {
  return entry.kind === 'official-secondary' ? entry.title : 'Daily #' + entry.puzzleNumber;
}

/** Keep the catalog and cursor intact; only reorganize its already-admitted display rows. */
export function UnifiedOfficialDailyArchiveSection({ page, practiceAvailable, competitiveAvailable }: {
  page: UnifiedArchivePage;
  practiceAvailable: boolean;
  competitiveAvailable: boolean;
}): JSX.Element {
  const isPlayable = (entry: UnifiedArchiveEntry) => entry.kind === 'sealed-primary'
    || (entry.kind === 'official-secondary' && practiceAvailable);
  const playable = page.dates.map(group => ({ ...group, editions: group.editions.filter(isPlayable) }))
    .filter(group => group.editions.length > 0);
  const unavailable = page.dates.flatMap(group => group.editions.filter(entry => !isPlayable(entry)));
  return (
    <section className="official-library" aria-label="Official Daily archive">
      <h2>Official Daily editions</h2>
      {page.dates.length === 0 ? (
        <p className="library-empty">No earlier official editions have been issued yet.</p>
      ) : playable.length === 0 ? (
        <p className="library-empty">No replayable official lineups on this page yet. Try the Archive beta below.</p>
      ) : (
        <>
          <p className="library-note">Pick a past lineup and play again.</p>
          {playable.map(group => (
            <section className="library-date-group" key={group.puzzleDate} aria-label={`Official puzzles for ${group.puzzleDate}`}>
              <h3><time dateTime={group.puzzleDate}>{dateLabel(group.puzzleDate)}</time></h3>
              <ul className="lineup-list">
                {group.editions.map(edition => (
                  <li key={`${edition.puzzleDate}:${edition.editionNumber}`}>
                    {edition.kind === 'sealed-primary' ? (
                      <a className="lineup-card" href={originalPrimaryReplayPath(edition.puzzleDate, edition.puzzleId)}>
                        <span><strong>{title(edition)}</strong><span className="lineup-description">Original scores</span></span>
                        <span className="lineup-action">Play / resume <span aria-hidden="true">→</span></span>
                      </a>
                    ) : edition.kind === 'official-secondary' && practiceAvailable ? (
                      <a className="lineup-card" href={`/daily/editions/${encodeURIComponent(edition.puzzleId)}?date=${encodeURIComponent(edition.puzzleDate)}`}>
                        <span><strong>{title(edition)}</strong><span className="lineup-description">{competitiveAvailable
                          ? 'Scored play' : 'Practice · no competitive score'}</span></span>
                        <span className="lineup-action">Play / resume <span aria-hidden="true">→</span></span>
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      {unavailable.length > 0 && <details className="game-disclosure">
        <summary>Earlier lineups not available to replay ({unavailable.length} on this page)</summary>
        <div style={{ padding: '0 14px 14px' }}>
          <p className="library-note">Original historical scores are preserved. These lineups cannot currently be replayed.</p>
          <ul className="lineup-list">
            {unavailable.map(edition => <li className="archive-lineup" key={`${edition.puzzleDate}:${edition.editionNumber}`}>
              <strong>{title(edition)}</strong> · <time dateTime={edition.puzzleDate}>{dateLabel(edition.puzzleDate)}</time>
              <div>{edition.kind === 'legacy-primary' ? 'Historical replay unavailable' : 'Practice replay unavailable'}</div>
            </li>)}
          </ul>
        </div>
      </details>}
      {page.nextCursor === null ? null : (
        <p><a className="lineup-card" href={`/archive?afterDate=${encodeURIComponent(page.nextCursor.puzzleDate)}&afterEdition=${page.nextCursor.editionNumber}`}>
          <span>Older official editions</span><span className="lineup-action" aria-hidden="true">→</span>
        </a></p>
      )}
    </section>
  );
}
