'use client';
import { useGameCreators } from './useGameCreators';
import { primaryLineupTitle } from '../officialLineupDisplay';
import type { BrowserCompletedGame } from '../browserCompletedGameHistory';
import { useGameDisclosure, type GameView } from './gameViewMemory';
import { LastPlace, MyGames } from './MyGames';
import React, { useEffect, useMemo, useRef, useSyncExternalStore, type JSX } from 'react';
import { AccountGameViews } from './AccountGameViews';
import { type AccountGameResult, type AccountGameResultsPage } from '../accountGameResultsContract';
import { formatDailyNinePercentileOrdinal } from '../formatDailyNinePercentileOrdinal';
import { readDailyResultSelection } from '../dailyResultNavigation';
import { originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import { isPrimarySignedCohort } from '../primarySignedCohort';
import { BackToMyGames, PagedResults, ResultsList, ResultsView, useDeviceResults } from './ResultsView';
import { useGameSearch, type GameSearchItem } from './useGameSearch';
import { useAccountGameHistory } from './useAccountGameHistory';
import { RESULTS_PAGE_SIZE } from './resultPercentiles';

function subscribeToOrigin(): () => void { return () => {}; }
function browserOrigin(): string | null { return globalThis.location?.origin ?? null; }
function noOrigin(): null { return null; }
function browserSearch(): string { return globalThis.location?.search ?? ''; }
function noSearch(): string { return ''; }
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** Same Results destination for every lineup; legacy device history is not
 * account-verified and is never added to the account's lifetime totals. */
export function AccountGameResultsView({ datedMain = false, accountOrigin, signedCutover = null, originalPrimaryReplayEnabled = false }: {
  datedMain?:boolean; accountOrigin: string | null; signedCutover?: string | null; originalPrimaryReplayEnabled?: boolean;
}): JSX.Element {
  const origin = useSyncExternalStore(subscribeToOrigin, browserOrigin, noOrigin);
  const search = useSyncExternalStore(subscribeToOrigin, browserSearch, noSearch);
  const query = new URLSearchParams(search);
  const selection = readDailyResultSelection(query);
  // Historical exact-result links must retain their existing device-local view.
  const legacySelection = query.has('archivePuzzleId') || (selection !== null
    && !isPrimarySignedCohort({ ...selection, rulesetVersion: 'points-v4' }, signedCutover));
  const enabled = accountOrigin !== null && accountOrigin === origin && !legacySelection;
  const { state, loadOlder, refresh, loadingOlder, olderError } = useAccountGameHistory(enabled, enabled ? selection : null);
  if (!enabled) return <>{!legacySelection && accountOrigin === null && <><MyGames datedMain={datedMain} replay={originalPrimaryReplayEnabled} owner={null}/><h2>Completed</h2></>}
    <DeviceHistory originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} /></>;
  if (state.kind === 'guest') return <>
    {!selection && <><MyGames datedMain={datedMain} replay={originalPrimaryReplayEnabled} owner={null}/><h2>Completed</h2></>}
    <p className="library-note"><a href="/account">Sign in</a> to see completed games saved to your account across devices.</p>
    <DeviceHistory view={state.view} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
  </>;
  if (state.kind === 'checking') return <p role="status">Checking your account…</p>;
  if (state.kind === 'selected') return <>
    {state.result ? <>
      <BackToMyGames />
      <ul className="games-completed" aria-label="Selected account result">
        <AccountResultCard result={state.result} expanded originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
      </ul>
    </> : <>
      <p>No completed result is saved to your account for this lineup.</p>
      <DeviceHistory originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
    </>}
  </>;
  if (state.kind !== 'ready') return <>
    {selection && <BackToMyGames />}
    <p role="status">{state.kind === 'account_changed' ? 'Your account changed. Refresh to see its results.' : 'Account results are temporarily unavailable.'}</p>
    <button className="button-secondary" type="button" onClick={() => { void refresh(); }}>Refresh</button>
  </>;
  return <AccountCollection key={state.accountId} state={state} datedMain={datedMain}
    originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} refresh={refresh}
    pagination={{loadingOlder, olderError, loadOlder}} />;
}

function AccountCollection({state, datedMain, originalPrimaryReplayEnabled, refresh, pagination}: {
  state: Extract<ReturnType<typeof useAccountGameHistory>['state'], {kind:'ready'}>;
  datedMain: boolean; originalPrimaryReplayEnabled: boolean; refresh: () => void; pagination: Paging;
}) {
  const { history } = useDeviceResults(false);
  const named = useMemo(() => history?.status === 'ready' ? history.games.filter(game => game.editionTitle) : [], [history]);
  const older = useMemo(() => history?.status === 'ready'
    ? { ...history, games: history.games.filter(game => !game.editionTitle) } : history, [history]);
  const disclosure = useGameDisclosure(state.view, 'older');
  const [showOlder, setShowOlder] = React.useState(state.view.expanded.has('older'));
  return <AccountGameViews view={state.view} stats={state.page.stats}>
    {visible => <>
      <MyGames datedMain={datedMain} replay={originalPrimaryReplayEnabled} owner={state.accountId} progress={state.page.progress} retry={refresh}
        completed={[...state.page.results.map(result=>result.lineupId), ...named.map(game=>game.puzzleId)]}/>
      {history?.status === 'unavailable' && <p className="library-note" role="status">Saved results aren’t available in this browser right now.</p>}
      {history && <AccountResultsList visible={visible} owner={state.accountId} page={state.page} pagination={pagination}
        named={named} view={state.view} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />}
      <details ref={disclosure} className="account-device-history" onToggle={event => setShowOlder(event.currentTarget.open)}>
        <summary>Older results saved on this device</summary>
        {showOlder && visible && <>
          <DeviceNotice />
          <ResultsList history={older} view={state.view.older} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
        </>}
      </details>
    </>}
  </AccountGameViews>;
}

function DeviceNotice() {
  return <p className="library-note">Saved on this device · clearing site data removes history. Not associated with your account.</p>;
}

function DeviceHistory({ originalPrimaryReplayEnabled, view }: { originalPrimaryReplayEnabled: boolean; view?: GameView }) {
  return <>
    <DeviceNotice />
    <ResultsView view={view} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
  </>;
}
function accountGameTitle(result: AccountGameResult): string {
  return result.lineupDate === null ? result.lineupTitle
    : primaryLineupTitle(result.lineupDate, result.lineupTitle + ' #' + result.lineupNumber);
}

// Same inclusive, self-excluding comparison as the lifetime percentile.
function accountPercentile({ rank }: AccountGameResult): number | null {
  return rank ? 100 * (rank.total - rank.place) / (rank.total - 1) : null;
}

type Paging = Pick<ReturnType<typeof useAccountGameHistory>, 'loadingOlder' | 'olderError' | 'loadOlder'>;

const noEditions: BrowserCompletedGame[] = [];

export function AccountResultsList({ owner, page, named = noEditions, view, originalPrimaryReplayEnabled = false, pagination, visible = true }: {
  named?: BrowserCompletedGame[]; view?: GameView | undefined;
  visible?: boolean; owner?: string; page: AccountGameResultsPage; originalPrimaryReplayEnabled?: boolean; pagination?: Paging;
}): JSX.Element {
  const {names:creators,pending} = useGameCreators(page.results.filter(result => result.lineupDate === null).map(result => result.lineupId));
  const [cache] = React.useState(() => new WeakMap<BrowserCompletedGame, string | null>());
  const editions = useMemo(() => new Map(named.map(game => [game.key, game])), [named]);
  const items = useMemo(() => page.results.map((result): GameSearchItem => ({
    key: result.resultKey, title: accountGameTitle(result), puzzleNumber: result.lineupNumber,
    date: result.lineupDate ?? result.recordedAt, recordedAt: result.recordedAt, creator: creators[result.lineupId],
    type: result.lineupDate === null ? 'custom' : 'daily',
    score: result.points, percentile: accountPercentile(result),
  })).concat(named.map((game): GameSearchItem => ({
    key: game.key, date: game.puzzleDate, title: game.editionTitle!, type: 'themed', score: game.score, percentile: null,
  }))), [page.results, creators, named]);
  const byKey = useMemo(() => new Map(page.results.map(result => [result.resultKey, result])), [page.results]);
  const { keys, controls, active, deviceOnly, resetKey } = useGameSearch(items, pending || !!page.nextCursor && !!pagination && !pagination.olderError, true, !!pagination?.olderError, view);
  const requested = useRef(new Set<string>());
  const { nextCursor } = page;
  // Once device history is known, restore only the selected mixed page.
  // Only the unpaged account list needs to follow off-screen disclosures.
  const loaded = page.results.length;
  // Newest first is complete through the last fetched account row, including
  // device rows ahead of it. Older device rows can still move on the next read.
  const last = page.results.at(-1);
  const covered = !active && named.length && last ? keys.indexOf(last.resultKey) + 1 : loaded;
  const restore = !deviceOnly && nextCursor && pagination && !pagination.olderError && view && loaded < view.accountDepth && (named.length > 0
    ? view.page > 0 && covered < (view.page + 1) * RESULTS_PAGE_SIZE
    : [...view.expanded].some(key => /^(primary_signed|custom_v2):/.test(key) && !byKey.has(key)));
  useEffect(() => {
    if (!visible || deviceOnly || (!active && !restore) || !nextCursor || !pagination || pagination.loadingOlder || pagination.olderError
      || requested.current.has(nextCursor)) return;
    requested.current.add(nextCursor);
    void pagination.loadOlder();
  }, [visible, deviceOnly, active, nextCursor, pagination, restore]);
  function accountCard(key: string) {
    const result = byKey.get(key)!;
    return <AccountResultCard key={key} view={view} owner={owner} result={result}
      creator={creators[result.lineupId]} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />;
  }
  return <>
    <h2>Completed</h2>
    {items.length === 0 ? <p>No completed games saved to your account yet.</p> : <>
      {controls}
      {!active && <p className="library-note" role="status">{named.length > 0
        ? <>{page.results.length}{page.nextCursor && ' of ' + page.stats.games} on your account · {named.length} on this device</>
        : <>{page.results.length} of {page.stats.games} completed games</>}</p>}
      {restore ? <p role="status">Loading older games…</p> : keys.length > 0 && (named.length > 0
        ? <PagedResults key={resetKey} compare={visible} games={keys.map(key => editions.get(key) ?? key)} creators={creators}
            cache={cache} view={view} renderAccount={accountCard} expanded={false} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled}/>
        : <ul className="games-completed" aria-label="Your account results">{keys.map(accountCard)}</ul>)}
    </>}
    {!deviceOnly && nextCursor && pagination && <p className="my-results-pagination">
      <button type="button" className="button-secondary" disabled={pagination.loadingOlder} onClick={() => { void pagination.loadOlder(); }}>
        {pagination.loadingOlder ? 'Loading…' : pagination.olderError ? 'Retry older games' : 'Show older games'}
      </button>
    </p>}
    {!deviceOnly && pagination?.olderError && <p role="status">Older results are temporarily unavailable. Try again.</p>}
  </>;
}
export function AccountResultCard({ owner, view, creator, result, expanded = false, originalPrimaryReplayEnabled = false }: { view?: GameView | undefined; owner?: string | undefined; creator?: string | undefined; result: AccountGameResult; expanded?: boolean; originalPrimaryReplayEnabled?: boolean }): JSX.Element {
  const disclosure = useGameDisclosure(view, result.resultKey);
  const title = accountGameTitle(result);
  const percentile = accountPercentile(result);
  const date = result.lineupDate ?? result.recordedAt;
  const dateValue = result.lineupDate === null ? new Date(date) : new Date(date + 'T00:00:00Z');
  return <li><details className="my-result" ref={disclosure} open={expanded || undefined}>
    <summary className="games-completed-row">
      <span className="games-info">
        <strong>{title}</strong>
        <small><time dateTime={date}>{dateFormat.format(dateValue)}</time>{creator && <> · by {creator}</>}</small>
        {result.rank && percentile !== null && <small>#{result.rank.place} of {result.rank.total} · {formatDailyNinePercentileOrdinal(Math.round(percentile))} Percentile</small>}
      </span>
      <span className="games-score"><span className="my-result-label">Score </span>{result.points} pts</span>
      <span className="games-chevron" aria-hidden="true"/>
    </summary>
    <div className="my-result-detail">
      <p className="my-result-full-title">{result.points} / {result.maximumPoints} pts</p>
      <p className="my-result-status">Saved to your account{result.populationAdmitted ? '' : ' · Noncompetitive result'}</p>
      {!result.rank && owner && <LastPlace key={owner+result.lineupId} owner={owner} id={result.lineupId}/>}
      {!expanded && result.lineupDate === null && <p><a href={'/custom/' + result.lineupId}>Open lineup</a></p>}
      {result.lineupDate !== null && originalPrimaryReplayEnabled && <p><a href={originalPrimaryReplayPath(result.lineupDate, result.lineupId)}>Open scorecard</a></p>}
      <table className="my-result-table">
        <caption>{title} · At-bat results</caption>
        <thead><tr><th scope="col">AB</th><th scope="col">Initials</th><th scope="col">Outcome</th><th scope="col">Points</th></tr></thead>
        <tbody>{result.atBats.map(fact => <tr key={fact.pitchNumber}>
          <th scope="row">{fact.pitchNumber}</th><td>{fact.initials}</td><td>{fact.outcome}</td><td>{fact.score}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </details></li>;
}
