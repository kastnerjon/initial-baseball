'use client';

import { libraryCompletion } from '../gameLibrary';
import { LastPlace } from './MyGames';
import React, { useEffect, useMemo, useState, type JSX } from 'react';
import {
  readBrowserCompletedGameHistory, type BrowserCompletedGameHistory, type BrowserCompletedGame,
} from '../browserCompletedGameHistory';
import { isOriginalPrimaryPuzzleId, originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import { readDailyResultSelection, type DailyResultSelection } from '../dailyResultNavigation';
import { submitCompletedDailyResultIfNeeded } from '../dailyCompletedResultClient';
import { isDailyResultCollectionEnabled } from '../dailyGameplayPersistenceAuthority';
import { matchesDailyResultSelection, retrySelectedDailyResult } from './selectedDailyResultRecovery';
import { SIGNED_GAME_HISTORY_CHANGED } from '../signedGameCompletionOutbox';
import { RESULTS_PAGE_SIZE, resultComparisonKey, useResultPercentiles } from './resultPercentiles';

export function ResultsView({ originalPrimaryReplayEnabled = false }: { originalPrimaryReplayEnabled?: boolean } = {}): JSX.Element {
  const [history, setHistory] = useState<BrowserCompletedGameHistory | null>(null);
  const [archivePuzzleId, setArchivePuzzleId] = useState<string | null>(null);
  const [dailySelection, setDailySelection] = useState<DailyResultSelection | null>(null);
  useEffect(() => {
    let active = true;
    function readHistory(): BrowserCompletedGameHistory {
      try { return readBrowserCompletedGameHistory(globalThis.localStorage); }
      catch { return { status: 'unavailable' }; }
    }
    const localHistory = readHistory();
    setHistory(localHistory);
    const query = new URLSearchParams((globalThis as { location?: { search?: string } }).location?.search ?? '');
    const requested = query.get('archivePuzzleId');
    const selection = readDailyResultSelection(query);
    setDailySelection(selection);
    // Render retained results immediately; retry only the existing exact primary submission.
    void retrySelectedDailyResult(localHistory, selection, {
      submit: submitCompletedDailyResultIfNeeded, eligible: isDailyResultCollectionEnabled,
    }).then(attempted => {
      if (active && attempted) setHistory(readHistory());
    }).catch(() => { /* Keep the retained scorecard available on delivery failure. */ });
    if (requested !== null && /^archive-beta-v1-daily-[1-9]\d{0,5}$/.test(requested)) {
      setArchivePuzzleId(requested);
    }
    function refreshLocal() { if (active) setHistory(readHistory()); }
    window.addEventListener(SIGNED_GAME_HISTORY_CHANGED, refreshLocal);
    window.addEventListener('storage', refreshLocal);
    window.addEventListener('focus', refreshLocal);
    return () => {
      active = false;
      window.removeEventListener(SIGNED_GAME_HISTORY_CHANGED, refreshLocal);
      window.removeEventListener('storage', refreshLocal);
      window.removeEventListener('focus', refreshLocal);
    };
  }, []);
  return <ResultsList history={history} archivePuzzleId={archivePuzzleId} dailySelection={dailySelection} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />;
}

export function ResultsList({ history, archivePuzzleId = null, dailySelection = null, originalPrimaryReplayEnabled = false }: {
  history: BrowserCompletedGameHistory | null;
  archivePuzzleId?: string | null;
  dailySelection?: DailyResultSelection | null;
  originalPrimaryReplayEnabled?: boolean;
}): JSX.Element {
  if (history === null) return <p role="status">Loading your saved results…</p>;
  if (history.status === 'unavailable') return <p role="status">Saved results aren’t available in this browser right now.</p>;
  return <ReadyResults key={dailySelection ? JSON.stringify(dailySelection) : archivePuzzleId ?? 'all'} history={history} archivePuzzleId={archivePuzzleId} dailySelection={dailySelection}
    originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />;
}

function ReadyResults({ history, archivePuzzleId, dailySelection, originalPrimaryReplayEnabled }: {
  history: Extract<BrowserCompletedGameHistory, { status: 'ready' }>;
  archivePuzzleId: string | null;
  dailySelection: DailyResultSelection | null;
  originalPrimaryReplayEnabled: boolean;
}): JSX.Element {
  const [page, setPage] = useState(0);
  const games = useMemo(() => dailySelection !== null ? history.games.filter(game =>
    matchesDailyResultSelection(game, dailySelection))
    : archivePuzzleId === null ? history.games
    : history.games.filter(game => game.mode === 'Archive' && game.puzzleId === archivePuzzleId), [history, archivePuzzleId, dailySelection]);
  const pageCount = Math.ceil(games.length / RESULTS_PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const first = currentPage * RESULTS_PAGE_SIZE;
  const visible = useMemo(() => games.slice(first, first + RESULTS_PAGE_SIZE), [games, first]);
  const ranks = useResultPercentiles(visible);
  return <>
    {archivePuzzleId !== null || dailySelection !== null ? <p><a href="/results">Show all saved results</a></p> : null}
    {history.unreadableRecords > 0 ? <p>Some saved results couldn’t be read.</p> : null}
    {games.length === 0 ? <p>{dailySelection !== null ? 'No completed result is saved here for this Daily lineup.' : archivePuzzleId === null
      ? 'No completed games are saved here yet.'
      : 'No completed result is saved here for this archive puzzle.'}</p> : <>
      <div className="my-results-count"><strong>{games.length} completed {games.length === 1 ? 'lineup' : 'lineups'}</strong><span>Newest first</span></div>
      <p className="my-results-legend">Percentile compares your score with other completed games for the same lineup. A dash means unavailable.</p>
      <div className="scorebook-header scorebook-results-grid" aria-hidden="true">
        <span>Lineup</span><span>Score</span><span>Percentile</span><span />
      </div>
      <ul className="my-results-list scorebook-list" aria-label="Your completed games">
        {visible.map(game => <ResultCard key={game.key} game={game} percentile={ranks?.get(game.key)}
          originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} expanded={dailySelection !== null} />)}
      </ul>
      {pageCount > 1 && <nav className="my-results-pagination" aria-label="Results pages">
        <button type="button" className="button-secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span aria-live="polite">{first + 1}–{Math.min(first + RESULTS_PAGE_SIZE, games.length)} of {games.length}</span>
        <button type="button" className="button-secondary" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
      </nav>}
    </>}
  </>;
}

const resultDateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function ResultCard({ game, percentile, originalPrimaryReplayEnabled = false, expanded = false }: {
  game: BrowserCompletedGame; percentile?: string | null | undefined; originalPrimaryReplayEnabled?: boolean; expanded?: boolean;
}): JSX.Element {
  const pending = percentile === undefined && resultComparisonKey(game) !== null;
  const rank = percentile ?? (pending ? '…' : '—');
  const title = game.customTitle ?? game.editionTitle ?? game.mode + ' #' + game.puzzleNumber;
  return (
    <li>
      <details className="my-result" open={expanded || undefined}>
        <summary className="scorebook-row scorebook-results-grid">
          <span className="my-result-title">
            <strong title={title}>{title}</strong>
            <time dateTime={game.puzzleDate}>{resultDateFormat.format(new Date(game.puzzleDate + 'T00:00:00Z'))}{game.editionTitle && ' · Daily #' + game.puzzleNumber}</time>{libraryCompletion(game) && <LastPlace owner={null} id={game.puzzleId}/>}
          </span>
          <span className="my-result-metric">
            <span className="my-result-label">Score</span>
            <strong className="my-result-score">{game.maximum === null
              ? game.score + ' runs' : game.score + ' / ' + game.maximum}</strong>
          </span>
          <span className="my-result-metric my-result-percentile">
            <span className="my-result-label">Percentile</span>
            <strong>{percentile == null ? <><span className="sr-only">{pending ? 'Loading percentile' : 'Percentile unavailable'}</span><span aria-hidden="true">{rank}</span></> : percentile}</strong>
          </span>
          <span className="my-result-open" aria-hidden="true">⌄</span>
        </summary>
        <div className="my-result-detail">
          {(game.editionTitle || game.customTitle) && <p className="my-result-full-title">{game.editionTitle ?? game.customTitle}</p>}
          <p className="my-result-status">{game.submissionStatus === 'submitted'
            ? (game.populationAdmitted === false ? 'Saved result · Noncompetitive result' : 'Saved result') : 'Saved locally · not confirmed as submitted'}</p>
          {game.mode === 'Custom' && <p><a href={'/custom/' + game.puzzleId}>Open lineup</a></p>}
          {game.editionTitle && <p><a href={`/daily/editions/${game.puzzleId}?date=${game.puzzleDate}`}>Open scorecard</a></p>}
          {originalPrimaryReplayEnabled && game.originalPrimaryReplay === true && game.mode === 'Daily'
            && game.rulesetVersion === 'points-v4' && isOriginalPrimaryPuzzleId(game.puzzleDate, game.puzzleId)
            && <p><a href={originalPrimaryReplayPath(game.puzzleDate, game.puzzleId)}>Open scorecard</a></p>}
          <table className="my-result-table">
            <caption>{title} · At-bat results</caption>
            <thead><tr><th scope="col">AB</th><th scope="col">Initials</th>
              <th scope="col">Outcome</th><th scope="col">{game.maximum === null ? 'Runs' : 'Points'}</th></tr></thead>
            <tbody>{game.atBats.map(atBat => <tr key={atBat.pitchNumber}>
              <th scope="row">{atBat.pitchNumber}</th><td>{atBat.initials}</td>
              <td>{atBat.outcome}</td><td>{atBat.score}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </li>
  );
}
