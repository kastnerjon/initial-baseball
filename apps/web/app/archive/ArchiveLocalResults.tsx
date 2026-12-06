'use client';

import React, { useEffect, useState, type JSX } from 'react';
import {
  readBrowserCompletedGameHistory, type BrowserCompletedGameHistory,
} from '../browserCompletedGameHistory';
import { readBrowserArchiveSavedProgress } from './browserArchiveSavedProgress';

export type IssuedArchiveListEntry = Readonly<{
  dailyNumber: number;
  puzzleDate: string;
}>;

/** Browser-local summary only; server-issued archive identities remain authoritative. */
export function ArchiveLocalResults({ puzzles }: {
  puzzles: readonly IssuedArchiveListEntry[];
}): JSX.Element {
  const [history, setHistory] = useState<BrowserCompletedGameHistory | null>(null);
  const [savedProgress, setSavedProgress] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    try {
      const storage = globalThis.localStorage;
      setHistory(readBrowserCompletedGameHistory(storage));
      setSavedProgress(readBrowserArchiveSavedProgress(storage, puzzles));
    } catch { setHistory({ status: 'unavailable' }); }
  }, [puzzles]);
  return <ArchiveLocalResultsList puzzles={puzzles} history={history} savedProgress={savedProgress} />;
}

/** Intentionally does not infer "unplayed" from missing completed-result storage. */
export function ArchiveLocalResultsList({ puzzles, history, savedProgress }: {
  puzzles: readonly IssuedArchiveListEntry[];
  history: BrowserCompletedGameHistory | null;
  savedProgress?: ReadonlySet<string>;
}): JSX.Element {
  const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  return <>
    <div className="scorebook-header scorebook-archive-grid" aria-hidden="true"><span>Date</span><span>Lineup</span><span>Status</span><span /></div>
    <ul className="scorebook-list" aria-label="Issued archive puzzles">
    {puzzles.map(puzzle => {
      const puzzleId = 'archive-beta-v1-daily-' + puzzle.dailyNumber;
      const completions = history?.status === 'ready'
        ? history.games.filter(game => game.mode === 'Archive'
          && game.puzzleId === puzzleId
          && game.puzzleDate === puzzle.puzzleDate
          && game.puzzleNumber === puzzle.dailyNumber)
        : [];
      const cells = <>
        <time className="scorebook-date" dateTime={puzzle.puzzleDate}>{dateFormat.format(new Date(puzzle.puzzleDate + 'T00:00:00Z'))}</time>
        <span className="scorebook-name"><strong>Archive beta #{puzzle.dailyNumber}</strong>
          {completions.length === 0 && savedProgress?.has(puzzleId) && <small className="sr-only">Saved local progress · Resume</small>}
        </span>
        <span className="scorebook-status">{completions.length ? 'Results' : savedProgress?.has(puzzleId) ? 'Resume' : 'Play / resume'}</span>
        <span aria-hidden="true">{completions.length ? '⌄' : '›'}</span>
      </>;
      return <li key={puzzle.dailyNumber}>
        {completions.length === 0 ? <a className="scorebook-row scorebook-archive-grid" href={'/archive/' + puzzle.dailyNumber}>{cells}</a> : (
          <details>
            <summary className="scorebook-row scorebook-archive-grid">{cells}</summary>
            <div className="scorebook-disclosure-content">
              <p><a href={'/archive/' + puzzle.dailyNumber}>Open puzzle</a></p>
              <ul className="library-note" aria-label={'Your saved results for archive beta ' + puzzle.dailyNumber}>
            {completions.map(game => <li key={game.key}>
              {game.submissionStatus === 'submitted' ? 'Saved here' : 'Saved locally (submission not confirmed)'}
              {' · '}{game.maximum === null ? game.score + ' runs' : game.score + ' / ' + game.maximum}
              {' · '}{game.rulesetVersion}
              {' · '}<a href={'/results?archivePuzzleId=' + encodeURIComponent(puzzleId)}>
                View at-bat details
              </a>
            </li>)}
              </ul>
            </div>
          </details>
        )}
      </li>;
    })}
    </ul>
  </>;
}
