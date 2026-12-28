'use client';
import { useGameCreators } from './useGameCreators';
import { LastPlace, MyGames } from './MyGames';
import React, { useEffect, useMemo, useRef, useSyncExternalStore, type JSX } from 'react';
import { ERA_RANK_MIN_AB, type AccountGameResult, type AccountGameStats, type AccountGameResultsPage } from '../accountGameResultsContract';
import { formatDailyNinePercentileOrdinal } from '../formatDailyNinePercentileOrdinal';
import { readDailyResultSelection } from '../dailyResultNavigation';
import { originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import { isPrimarySignedCohort } from '../primarySignedCohort';
import { BackToMyGames, ResultsView } from './ResultsView';
import { useGameSearch, type GameSearchItem } from './useGameSearch';
import { useAccountGameHistory } from './useAccountGameHistory';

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
    <DeviceHistory originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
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
  return <>
    <MyGames datedMain={datedMain} replay={originalPrimaryReplayEnabled} key={state.accountId} owner={state.accountId} completed={state.page.results.map(result=>result.lineupId)}/>
    <AccountResultsList key={"results:" + state.accountId} owner={state.accountId} page={state.page} pagination={{loadingOlder, olderError, loadOlder}} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
    {state.page.nextCursor !== null && <p className="my-results-pagination">
      <button type="button" className="button-secondary" disabled={loadingOlder} onClick={() => { void loadOlder(); }}>
        {loadingOlder ? 'Loading…' : olderError ? 'Retry older games' : 'Show older games'}
      </button>
    </p>}
    {olderError && <p role="status">Older results are temporarily unavailable. Try again.</p>}
    <details className="account-device-history">
      <summary>Older results saved on this device</summary>
      <DeviceHistory originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
    </details>
  </>;
}

function DeviceHistory({ originalPrimaryReplayEnabled }: { originalPrimaryReplayEnabled: boolean }) {
  return <>
    <p className="library-note">Saved on this device · clearing site data removes history. Not associated with your account.</p>
    <ResultsView originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
  </>;
}
export function AccountStats({ stats }: { stats: AccountGameStats }): JSX.Element {
  const average = stats.atBats > 0 ? (stats.points * 9 / stats.atBats).toFixed(1) : '—';
  const { insights } = stats;
  const percentile = insights?.avgPercentile == null ? '—'
    : formatDailyNinePercentileOrdinal(Math.round(insights.avgPercentile));
  const covered = insights?.eras.reduce((sum, era) => sum + era.ab, 0) ?? 0;
  return <section className="account-result-stats" aria-label="Lifetime account statistics">
    <h2>My Stats</h2>
    <dl className="account-result-stat-grid">
      <div><dt>Games</dt><dd>{stats.games}</dd></div>
      <div><dt>Avg score</dt><dd>{average}</dd></div>
      <div><dt>Avg percentile</dt><dd>{percentile}</dd></div>
      <div><dt>Guessed</dt><dd>{stats.atBats ? `${stats.atBats - stats.strikeouts}/${stats.atBats}` : '—'}</dd></div>
    </dl>
    <p className="my-results-legend">Average score is points per 9 at-bats across all saved account games.
      {insights && <> Percentile available for {insights.comparedGames} of {stats.games} games.</>}</p>
    {insights && covered > 0 && <>
      <h2>Performance by Era</h2>
      <table className="my-result-table account-era-table" aria-label="Performance by era">
        <thead><tr><th scope="col">Rank</th><th scope="col">Era</th>
          <th scope="col">Guessed</th><th scope="col">Pts/AB</th></tr></thead>
        <tbody>{insights.eras.map(era =>
          <tr key={era.decade}>
            <td>{era.ab >= ERA_RANK_MIN_AB
              ? 1 + insights.eras.findIndex(other => other.points * era.ab === era.points * other.ab)
              : '—'}</td>
            <th scope="row">{era.decade}</th>
            <td>{era.guessed}/{era.ab}</td>
            <td>{(era.points / era.ab).toFixed(2)}</td>
          </tr>)}</tbody>
      </table>
      <p className="my-results-legend">Ranked by points per at-bat after {ERA_RANK_MIN_AB} at-bats in a decade.
        {covered < stats.atBats && <> Era available for {covered} of {stats.atBats} at-bats.</>}</p>
    </>}
  </section>;
}
function accountGameTitle(result: AccountGameResult): string {
  return result.lineupNumber === null ? result.lineupTitle : result.lineupTitle + ' #' + result.lineupNumber;
}

// Same inclusive, self-excluding comparison as the lifetime percentile.
function accountPercentile({ rank }: AccountGameResult): number | null {
  return rank ? 100 * (rank.total - rank.place) / (rank.total - 1) : null;
}

type Paging = Pick<ReturnType<typeof useAccountGameHistory>, 'loadingOlder' | 'olderError' | 'loadOlder'>;

export function AccountResultsList({ owner, page, originalPrimaryReplayEnabled = false, pagination }: {
  owner?: string; page: AccountGameResultsPage; originalPrimaryReplayEnabled?: boolean; pagination?: Paging;
}): JSX.Element {
  const {names:creators,pending} = useGameCreators(page.results.filter(result => result.lineupDate === null).map(result => result.lineupId));
  const items = useMemo(() => page.results.map((result): GameSearchItem => ({
    key: result.resultKey, title: accountGameTitle(result),
    date: result.lineupDate ?? result.recordedAt, recordedAt: result.recordedAt, creator: creators[result.lineupId],
    type: result.lineupDate === null ? 'custom' : 'daily',
    score: result.points, percentile: accountPercentile(result),
  })), [page.results, creators]);
  const byKey = useMemo(() => new Map(page.results.map(result => [result.resultKey, result])), [page.results]);
  const { keys, controls, active } = useGameSearch(items, pending || !!page.nextCursor && !!pagination && !pagination.olderError, true, !!pagination?.olderError);
  const requested = useRef(new Set<string>());
  const { nextCursor } = page;
  useEffect(() => {
    // Only fetch beyond the visible page for an explicit search, filter or sort.
    // Failed pages can be retried using the existing manual control.
    if (!active || !nextCursor || !pagination || pagination.loadingOlder || pagination.olderError
      || requested.current.has(nextCursor)) return;
    requested.current.add(nextCursor);
    void pagination.loadOlder();
  }, [active, nextCursor, pagination]);
  return <>
    <AccountStats stats={page.stats} />
    <h2>Completed</h2>
    {page.results.length === 0 ? <p>No completed games saved to your account yet.</p> : <>
      {controls}
      {!active && <p className="library-note" role="status">{keys.length} of {page.stats.games} completed games</p>}
      {keys.length > 0 && <ul className="games-completed" aria-label="Your account results">
        {keys.map(key => {
          const result = byKey.get(key)!;
          return <AccountResultCard key={key} owner={owner} result={result}
            creator={creators[result.lineupId]} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />;
        })}
      </ul>}
    </>}
  </>;
}
export function AccountResultCard({ owner, creator, result, expanded = false, originalPrimaryReplayEnabled = false }: { owner?: string | undefined; creator?: string | undefined; result: AccountGameResult; expanded?: boolean; originalPrimaryReplayEnabled?: boolean }): JSX.Element {
  const title = accountGameTitle(result);
  const percentile = accountPercentile(result);
  const date = result.lineupDate ?? result.recordedAt;
  const dateValue = result.lineupDate === null ? new Date(date) : new Date(date + 'T00:00:00Z');
  return <li><details className="my-result" open={expanded || undefined}>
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
