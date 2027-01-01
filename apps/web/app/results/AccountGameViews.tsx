'use client';

import React, { useState, type JSX, type ReactNode } from 'react';
import { useGameDisclosure, type GameView } from './gameViewMemory';
import { ERA_RANK_MIN_AB, type AccountGameStats } from '../accountGameResultsContract';
import { formatDailyNinePercentileOrdinal } from '../formatDailyNinePercentileOrdinal';

/** Keep search and expanded results mounted. A new verified account remounts both views. */
export function AccountGameViews({ stats, view, children }: { view?: GameView; stats: AccountGameStats; children: (visible: boolean) => ReactNode }): JSX.Element {
  const [showStats, setShowStats] = useState(view?.stats ?? false);
  function select(stats: boolean) {
    if (view) view.stats = stats;
    setShowStats(stats);
  }
  return <>
    <div role="group" aria-label="My Games views" className="library-views">
      <button type="button" aria-pressed={!showStats} onClick={() => select(false)}>Games</button>
      <button type="button" aria-pressed={showStats} onClick={() => select(true)}>My Stats</button>
    </div>
    <div hidden={showStats}>{children(!showStats)}</div>
    {showStats && <AccountStats stats={stats} view={view} />}
  </>;
}

export function AccountStats({ stats, view }: { stats: AccountGameStats; view?: GameView | undefined }): JSX.Element {
  const disclosure = useGameDisclosure(view, 'stats');
  const average = stats.atBats > 0 ? (stats.points * 9 / stats.atBats).toFixed(1) : '—';
  const { insights } = stats;
  const percentile = insights?.avgPercentile == null ? '—'
    : formatDailyNinePercentileOrdinal(Math.round(insights.avgPercentile));
  const covered = insights?.eras.reduce((sum, era) => sum + era.ab, 0) ?? 0;
  return <section className="account-result-stats" aria-label="Lifetime account statistics">
    <h2>Career</h2>
    <dl className="account-result-stat-grid">
      <div><dt>Games</dt><dd>{stats.games}</dd></div>
      <div><dt>Pts per 9 AB</dt><dd>{average}</dd></div>
      <div><dt>Avg percentile</dt><dd>{percentile}</dd></div>
      <div><dt>Guessed</dt><dd>{stats.atBats ? `${stats.atBats - stats.strikeouts}/${stats.atBats}` : '—'}</dd></div>
    </dl>
    <p className="my-results-legend">{stats.games === 0
      ? 'Your stats will appear after you finish a game and save it to your account.'
      : 'Based on completed games saved to your account.'}</p>
    {insights && covered > 0 && <>
      <h2>By decade</h2>
      <p className="my-results-legend">Ranked by points per at-bat. A decade needs {ERA_RANK_MIN_AB} at-bats to rank.</p>
      <table className="my-result-table account-era-table" aria-label="Performance by decade">
        <thead><tr><th scope="col">Rank</th><th scope="col">Decade</th>
          <th scope="col">Guessed</th><th scope="col">Pts/AB</th></tr></thead>
        <tbody>{insights.eras.map(era =>
          <tr key={era.decade}>
            <td>{era.ab >= ERA_RANK_MIN_AB
              ? 1 + insights.eras.findIndex(other => other.points * era.ab === era.points * other.ab)
              : '—'}</td>
            <th scope="row">{era.decade}</th>
            <td>{era.guessed}/{era.ab}</td>
            <td><span className="decade-average">
              <span className="decade-track" aria-hidden="true">
                <span style={{ width: (era.points / (4 * era.ab)) * 100 + '%' }} />
              </span>{(era.points / era.ab).toFixed(2)}
            </span></td>
          </tr>)}</tbody>
      </table>
      {covered < stats.atBats && <p className="my-results-legend">Decade available for {covered} of {stats.atBats} at-bats.</p>}
    </>}
    <details ref={disclosure} className="stats-explainer">
      <summary>How stats work</summary>
      <p>Average score is points per 9 at-bats across all saved account games. We divide your total points by your
        total at-bats and multiply by 9. Each at-bat counts equally, even in a shorter lineup.</p>
      <p>Guessed shows correct answers out of total at-bats. {covered > 0 && 'Each bar shows points per at-bat on a scale from 0 to 4.'}</p>
      {insights && <p>Percentile available for {insights.comparedGames} of {stats.games} games.
        Only games with a comparison count toward your average percentile.</p>}
    </details>
  </section>;
}
