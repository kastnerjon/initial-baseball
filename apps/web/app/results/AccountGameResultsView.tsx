'use client';
import { LastPlace, MyGames } from './MyGames';
import React, { useSyncExternalStore, type JSX } from 'react';
import { ERA_RANK_MIN_AB, type AccountGameResult, type AccountGameStats, type AccountGameResultsPage } from '../accountGameResultsContract';
import { formatDailyNinePercentileOrdinal } from '../formatDailyNinePercentileOrdinal';
import { readDailyResultSelection } from '../dailyResultNavigation';
import { originalPrimaryReplayPath } from '../originalPrimaryReplayIdentity';
import { isPrimarySignedCohort } from '../primarySignedCohort';
import { ResultsView } from './ResultsView';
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
    <p><a href="/results">Show all saved results</a></p>
    {state.result ? <ul className="my-results-list scorebook-list" aria-label="Selected account result">
      <AccountResultCard result={state.result} expanded />
    </ul> : <>
      <p>No completed result is saved to your account for this lineup.</p>
      <DeviceHistory originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
    </>}
  </>;
  if (state.kind !== 'ready') return <>
    <p role="status">{state.kind === 'account_changed' ? 'Your account changed. Refresh to see its results.' : 'Account results are temporarily unavailable.'}</p>
    <button className="button-secondary" type="button" onClick={() => { void refresh(); }}>Refresh</button>
  </>;
  return <>
    <MyGames datedMain={datedMain} replay={originalPrimaryReplayEnabled} key={state.accountId} owner={state.accountId} completed={state.page.results.map(result=>result.lineupId)}/>
    <AccountResultsList owner={state.accountId} page={state.page} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />
    {state.page.nextCursor !== null && <p className="my-results-pagination">
      <button type="button" className="button-secondary" disabled={loadingOlder} onClick={() => { void loadOlder(); }}>
        {loadingOlder ? 'Loading…' : 'Show older games'}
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
export function AccountResultsList({ owner, page, originalPrimaryReplayEnabled = false }: { owner?:string; page: AccountGameResultsPage; originalPrimaryReplayEnabled?: boolean }): JSX.Element {
  return <>
    <AccountStats stats={page.stats} />
    <h2>Completed</h2>
    {page.results.length === 0 ? <p>No completed games saved to your account yet.</p> : <>
      <div className="my-results-count"><strong>{page.results.length} of {page.stats.games} completed games</strong><span>Newest first</span></div>
      <div className="scorebook-header scorebook-results-grid" aria-hidden="true">
        <span>Lineup</span><span>Score</span><span>Rank</span><span />
      </div>
      <ul className="my-results-list scorebook-list" aria-label="Your account results">
        {page.results.map(result => <AccountResultCard {...(owner ? {owner} : {})} key={result.resultKey} result={result} originalPrimaryReplayEnabled={originalPrimaryReplayEnabled} />)}
      </ul>
    </>}
  </>;
}
export function AccountResultCard({ owner, result, expanded = false, originalPrimaryReplayEnabled = false }: { owner?:string; result: AccountGameResult; expanded?: boolean; originalPrimaryReplayEnabled?: boolean }): JSX.Element {
  const title = result.lineupNumber === null ? result.lineupTitle : result.lineupTitle + ' #' + result.lineupNumber;
  const date = result.lineupDate ?? result.recordedAt;
  const dateValue = result.lineupDate === null ? new Date(date) : new Date(date + 'T00:00:00Z');
  return <li><details className="my-result" open={expanded || undefined}>
    <summary className="scorebook-row scorebook-results-grid">
      <span className="my-result-title">
        <strong title={title}>{title}</strong>
        <time dateTime={date}>{dateFormat.format(dateValue)}</time>
      </span>
      <span className="my-result-metric"><span className="my-result-label">Score</span><strong>{result.points} / {result.maximumPoints}</strong></span>
      <span className="my-result-metric account-game-rank"><span className="my-result-label">Rank</span>
        <strong>{result.rank ? `#${result.rank.place} of ${result.rank.total}` : '—'}</strong>
      </span>
      <span className="my-result-open" aria-hidden="true">⌄</span>
    </summary>
    <div className="my-result-detail">
      <p className="my-result-status">Saved to your account{result.populationAdmitted ? '' : ' · Noncompetitive result'}</p>
      {!result.rank && owner && <LastPlace key={owner+result.lineupId} owner={owner} id={result.lineupId}/>}
      {!expanded && result.lineupDate === null && <p><a href={'/custom/' + result.lineupId}>Open lineup</a></p>}
      {!expanded && result.lineupDate !== null && originalPrimaryReplayEnabled && <p><a href={originalPrimaryReplayPath(result.lineupDate, result.lineupId)}>Open lineup</a></p>}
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
