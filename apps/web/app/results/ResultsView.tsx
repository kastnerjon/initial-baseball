'use client';

import { libraryCompletion } from '../gameLibrary';
import { useGameSearch, type GameSearchItem } from './useGameSearch';
import { useGameCreators } from './useGameCreators';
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
  const [cache] = useState(() => new WeakMap<BrowserCompletedGame, string | null>());
  const games = useMemo(() => dailySelection !== null ? history.games.filter(game =>
    matchesDailyResultSelection(game, dailySelection))
    : archivePuzzleId === null ? history.games
    : history.games.filter(game => game.mode === 'Archive' && game.puzzleId === archivePuzzleId), [history, archivePuzzleId, dailySelection]);
  const selected = archivePuzzleId !== null || dailySelection !== null;
  const customIds = useMemo(() => games.filter(game => game.mode === 'Custom').map(game => game.puzzleId), [games]);
  const {names:creators,pending} = useGameCreators(customIds);
  const items: GameSearchItem[] = games.map(game => ({
    key: game.key, date: game.puzzleDate,
    title: game.editionTitle ? game.editionTitle + ' Daily #' + game.puzzleNumber : resultTitle(game),
    type: game.mode === 'Custom' ? 'custom' : game.editionTitle ? 'themed' : game.mode === 'Archive' ? 'archive' : game.mode === 'Classic' ? 'classic' : 'daily',
    creator: game.mode === 'Custom' ? creators[game.puzzleId] : undefined,
    score: game.score, percentile: null,
  }));
  // Comparison reads are limited to the visible page. Never request older
  // percentiles to sort browser history or expose the opaque storage keys.
  const search = useGameSearch(items, pending, false);
  const byKey = useMemo(() => new Map(games.map(game => [game.key, game])), [games]);
  const ordered = selected ? games : search.keys.map(key => byKey.get(key)!);
  return <>
    {archivePuzzleId !== null || dailySelection !== null ? <p><a href="/results">Show all saved results</a></p> : null}
    {history.unreadableRecords > 0 ? <p>Some saved results couldn’t be read.</p> : null}
    {games.length === 0 ? <p>{dailySelection !== null ? 'No completed result is saved here for this Daily lineup.' : archivePuzzleId === null
      ? 'No completed games are saved here yet.'
      : 'No completed result is saved here for this archive puzzle.'}</p> : <>
      {!selected && search.controls}
      {!selected && !search.active &&
        <p className="library-note">{games.length} completed {games.length === 1 ? 'game' : 'games'}</p>}
      {ordered.length > 0 &&
        <PagedResults key={search.resetKey} games={ordered} creators={creators} cache={cache}
          expanded={dailySelection !== null} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />}
    </>}
  </>;
}

function resultTitle(game: BrowserCompletedGame) {
  const label = game.mode === 'Daily' ? 'Daily Nine' : game.mode;
  return game.customTitle ?? game.editionTitle ?? (game.puzzleNumber === null ? label : label + ' #' + game.puzzleNumber);
}

function PagedResults({ games, creators, cache, expanded, originalPrimaryReplayEnabled }: {
  games: BrowserCompletedGame[];
  cache: WeakMap<BrowserCompletedGame, string | null>;
  creators: Readonly<Record<string, string | undefined>>;
  expanded: boolean;
  originalPrimaryReplayEnabled: boolean;
}) {
  const [page, setPage] = useState(0);
  const pageCount = Math.ceil(games.length / RESULTS_PAGE_SIZE);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));
  const first = currentPage * RESULTS_PAGE_SIZE;
  const visible = useMemo(() => games.slice(first, first + RESULTS_PAGE_SIZE), [games, first]);
  const ranks = useResultPercentiles(visible, cache);
  return <>
    <ul className="games-completed" aria-label="Your completed games">
      {visible.map(game => <ResultCard key={game.key} game={game} percentile={ranks?.get(game.key)}
        originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} expanded={expanded}
        creator={game.mode === 'Custom' ? creators[game.puzzleId] : undefined} />)}
    </ul>
    {pageCount > 1 && <nav className="my-results-pagination" aria-label="Results pages">
      <button type="button" className="button-secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
      <span aria-live="polite">{first + 1}–{Math.min(first + RESULTS_PAGE_SIZE, games.length)} of {games.length}</span>
      <button type="button" className="button-secondary" disabled={currentPage + 1 >= pageCount} onClick={() => setPage(currentPage + 1)}>Next</button>
    </nav>}
  </>;
}

const resultDateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function ResultCard({ game, creator, percentile, originalPrimaryReplayEnabled = false, expanded = false }: {
  game: BrowserCompletedGame; creator?: string | undefined; percentile?: string | null | undefined; originalPrimaryReplayEnabled?: boolean; expanded?: boolean;
}): JSX.Element {
  const pending = percentile === undefined && resultComparisonKey(game) !== null;
  const title = resultTitle(game);
  return (
    <li>
      <details className="my-result" open={expanded || undefined}>
        <summary className="games-completed-row">
          <span className="games-info">
            <strong>{title}</strong>
            <small><time dateTime={game.puzzleDate}>{resultDateFormat.format(new Date(game.puzzleDate + 'T00:00:00Z'))}</time>
              {game.editionTitle && ' · Daily #' + game.puzzleNumber}{creator && ' · by ' + creator}</small>
            {percentile != null ? <small>{percentile} percentile</small> :
              <small className="sr-only">{pending ? 'Loading percentile' : 'Percentile unavailable'}</small>}
          </span>
          <span className="games-score"><span className="my-result-label">Score </span>
            {game.score + (game.maximum === null ? ' runs' : ' pts')}</span>
          <span className="games-chevron" aria-hidden="true" />
        </summary>
        <div className="my-result-detail">
          <p className="my-result-status">{game.maximum !== null && game.score + ' / ' + game.maximum + ' pts · '}
            {game.submissionStatus === 'submitted'
            ? (game.populationAdmitted === false ? 'Saved result · Noncompetitive result' : 'Saved result') : 'Saved locally · not confirmed as submitted'}</p>
          {libraryCompletion(game) && <LastPlace owner={null} id={game.puzzleId}/>}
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
