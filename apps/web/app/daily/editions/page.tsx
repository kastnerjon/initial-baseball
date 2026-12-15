import React, { type JSX } from 'react';
import { datedMainPath } from '../../officialMainNavigation';
import { notFound } from 'next/navigation';
import { isOfficialDailyArchiveVisible } from '../../serverOfficialDailyArchiveSection';
import {
  isOfficialDailyEditionChooserVisible, getOfficialDailyEditionPlayMode,
  readCurrentOfficialDailyEditionChoice,
} from '../../serverOfficialDailyEditionChoice';
import type { OfficialDailyEditionChoicePage } from '../../serverOfficialDailyEditionChoice';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Today’s Daily Puzzles | Initial Baseball',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Read-only edition choice: the original Daily remains primary; scored admission is separately gated. */
export default async function OfficialDailyEditionChoicePage({ searchParams }: PageProps): Promise<JSX.Element> {
  if (!isOfficialDailyEditionChooserVisible()) notFound();
  let page: OfficialDailyEditionChoicePage | null = null;
  let unavailable = false;
  try {
    const query = await searchParams;
    page = await readCurrentOfficialDailyEditionChoice({
      afterEdition: query.afterEdition, cursorDate: query.cursorDate,
    });
  } catch {
    unavailable = true;
  }
  return (
    <main className="page-shell">
      <section className="daily-card player-library">
        <header className="library-heading">
          <p className="eyebrow">Daily Nine</p>
          <h1>Today’s lineups</h1>
          {page ? <p><time dateTime={page.puzzleDate}>{page.puzzleDate}</time> · New lineups at midnight Pacific</p> : null}
        </header>
        <a className="lineup-card lineup-card-primary" href={page ? datedMainPath(page.puzzleDate) : '/'}>
          <span><span className="lineup-tag">Puzzle 1 · Daily</span><strong>Daily Nine</strong><span className="lineup-description">Nine players. Guess the lineup.</span></span>
          <span className="lineup-action">Play / resume <span aria-hidden="true">→</span></span>
        </a>
        {unavailable || page === null ? (
          <p className="library-empty" role="status">More lineups are temporarily unavailable. <a href="/daily/editions">Try again</a></p>
        ) : (
          <section aria-label={`Official Daily editions for ${page.puzzleDate}`}>
            <h2>More lineups</h2>
            {page.editions.length === 0 ? <p className="library-empty">No additional lineups today. Explore past lineups below.</p> : (
              <ul className="lineup-list">
                {page.editions.map(edition => {
                  const mode = getOfficialDailyEditionPlayMode(edition);
                  if (mode === 'unavailable') return <li key={edition.puzzleId}>{edition.title} · Temporarily unavailable</li>;
                  return (
                    <li key={edition.puzzleId}>
                      <a className="lineup-card" href={`/daily/editions/${encodeURIComponent(edition.puzzleId)}?date=${encodeURIComponent(page.puzzleDate)}`}>
                        <span><strong>{edition.title}</strong><span className="lineup-description">{mode === 'ranked' ? 'Scored play' : 'Practice · no competitive score'}</span></span>
                        <span className="lineup-action">Play / resume <span aria-hidden="true">→</span></span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            )}
            {page.nextCursor === null ? null : (
              <a href={`/daily/editions?afterEdition=${page.nextCursor}&cursorDate=${page.puzzleDate}`}>More official Daily puzzles</a>
            )}
          </section>
        )}
        <p><a href="/archive">{isOfficialDailyArchiveVisible()
          ? 'Explore past lineups' : 'Archive beta (earlier test puzzles)'}</a></p>
      </section>
    </main>
  );
}
