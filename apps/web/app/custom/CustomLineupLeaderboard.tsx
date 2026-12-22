'use client';

import React, { type JSX } from 'react';
import type { CustomActiveComparison, CustomCompetitiveSnapshot } from '../customCompetitiveSnapshot';

export function CustomLineupLeaderboard({ snapshot, status, refresh }: {
  snapshot: CustomActiveComparison | CustomCompetitiveSnapshot | undefined;
  status: 'loading' | 'unavailable';
  refresh?: () => void;
}): JSX.Element {
  const count = snapshot && ('eligibleCount' in snapshot ? snapshot.eligibleCount : snapshot.peerCount);
  return <section className="daily-nine-leaderboard" aria-label="Custom lineup leaderboard">
    <div className="daily-nine-leaderboard-heading">
      <h2>Top 10</h2>
      {count !== undefined && <span className="daily-nine-leaderboard-count">{count} eligible results</span>}
    </div>
    {snapshot ? <>
      {snapshot.leaderboard.length === 0 ? <p role="status">Waiting for another result</p> :
        <ol className="daily-nine-leaderboard-list">
          {snapshot.leaderboard.slice(0, 10).map((row, index) =>
            <li className="daily-nine-leaderboard-row" key={index}>
              <span className="daily-nine-leaderboard-rank">{row.rank}</span>
              <span className="daily-nine-leaderboard-name">{row.displayName ?? 'Anonymous'}{row.isSelf ? ' (you)' : ''}</span>
              <strong className="daily-nine-leaderboard-score">{row.points} PTS</strong>
            </li>)}
        </ol>}
      {'ownRank' in snapshot &&
        <p className="daily-nine-leaderboard-own">Your rank: #{snapshot.ownRank} of {snapshot.eligibleCount} · {snapshot.ownPoints} points</p>}
      {refresh && <button type="button" className="button-secondary" onClick={refresh}>Refresh leaderboard</button>}
    </> : status === 'unavailable' ? <>
      <p role="status">Leaderboard unavailable.</p>
      {refresh && <button type="button" className="button-secondary" onClick={refresh}>Retry comparison</button>}
    </> : <p role="status">Loading leaderboard…</p>}
  </section>;
}
