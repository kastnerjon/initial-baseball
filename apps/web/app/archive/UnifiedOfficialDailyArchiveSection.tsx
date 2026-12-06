import React, { type JSX } from 'react';
import { originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';

/**
 * Read-only A4 presentation for one historical official Daily archive.
 *
 * An editorial primary publication is not an issued gameplay identity.
 * Secondary IDs link to the same default-OFF shared Daily route, scored only when independently enabled.
 * Marked original-primary links retain the original gameplay identity.
 * Unmarked legacy editorial primaries remain deliberately nonplayable placeholders.
 */
export function UnifiedOfficialDailyArchiveSection({ page, practiceAvailable, competitiveAvailable }: {
  page: UnifiedArchivePage;
  practiceAvailable: boolean;
  competitiveAvailable: boolean;
}): JSX.Element {
  const hasSealed = page.dates.some(group => group.editions.some(edition => edition.kind === 'sealed-primary'));
  return (
    <section aria-label="Official Daily archive">
      <h2>Official Daily editions</h2>
      <p>Past official lineups. {practiceAvailable
        ? competitiveAvailable
          ? 'Published secondary editions support scored play; '
          : 'Published secondary editions are available for practice; '
        : 'Secondary practice is not yet available; '}{hasSealed
          ? 'verified original primary puzzles can be replayed.'
          : 'historical primary replay remains unavailable.'}</p>
      {page.dates.length === 0 ? (
        <p>No earlier official editions have been issued yet.</p>
      ) : (
        <div>
          {page.dates.map(group => (
            <section key={group.puzzleDate} aria-label={`Official puzzles for ${group.puzzleDate}`}>
              <h3>{group.puzzleDate}</h3>
              <ul>
                {group.editions.map(edition => (
                  <li key={`${edition.puzzleDate}:${edition.editionNumber}`}>
                    {edition.kind === 'legacy-primary' ? (
                      <>
                        <span>{`${edition.puzzleDate} – ${edition.title}`}</span>
                        {' · Historical replay unavailable'}
                      </>
                    ) : edition.kind === 'sealed-primary' ? (
                      <>
                        <a href={originalPrimaryReplayPath(edition.puzzleDate, edition.puzzleId)}>
                          {`${edition.puzzleDate} – ${edition.title}`}
                        </a>
                        {' · Scored play; original Daily results'}
                      </>
                    ) : practiceAvailable ? (
                      <>
                        <a href={`/daily/editions/${encodeURIComponent(edition.puzzleId)}?date=${encodeURIComponent(edition.puzzleDate)}`}>
                          {`${edition.puzzleDate} – ${edition.title}`}
                        </a>
                        {' · '}{competitiveAvailable
                          ? 'Scored play; results count for this edition'
                          : 'Practice only; scores are not submitted'}
                      </>
                    ) : (
                      <>
                        <span>{`${edition.puzzleDate} – ${edition.title}`}</span>
                        {' · Practice replay unavailable'}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {page.nextCursor === null ? null : (
        <a href={`/archive?afterDate=${encodeURIComponent(page.nextCursor.puzzleDate)}&afterEdition=${page.nextCursor.editionNumber}`}>
          Older official editions
        </a>
      )}
    </section>
  );
}
