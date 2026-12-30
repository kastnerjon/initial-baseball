'use client';
import React, { useEffect, useState, type JSX } from 'react';
import type { DailyNineDistributionPresentation } from '../dailyNineAtBatDistributionPresentation';
import { DailyNineAtBatDistribution } from './DailyNineAtBatDistribution';
import {ScoreBreakdownRow} from './ScoreBreakdownRow';
import type {ScoreBars} from '../atBatBars';

/** Display-only data, already authorized and formatted by the shared scorecard.
 * No raw answers, comparison payloads, gameplay state or callbacks cross this boundary. */
export type CompletedBoxScoreRow = Readonly<{
  pitchNumber: number;
  player: string;
  revealed: boolean;
  accessibleLabel: string;
  score: string;
  status: 'pending' | 'above' | 'tied' | 'below';
  distribution?: ScoreBars | null;
  liveDetail?: DailyNineDistributionPresentation | string;
  comparison: Readonly<{ average: string; percentile: string }> | null;
}>;

export function CompletedBoxScore({ rows, practiceOnly, initialExpandedAtBat = null }: {
  rows: readonly CompletedBoxScoreRow[];
  practiceOnly: boolean;
  initialExpandedAtBat?: number | null;
}): JSX.Element {
  const [active, select] = useState<number | null>(initialExpandedAtBat);
  useEffect(() => {
    // A reset or switch to practice must not reopen the previous selection.
    if (active !== null && (practiceOnly || !rows.some(row => row.pitchNumber === active))) select(null);
  }, [active, practiceOnly, rows]);
  return (
    <table className="your-nine-stat-sheet" aria-label="At-bat scores">
      <thead>
        <tr>
          <th scope="col">Player</th>
          <th scope="col">PTS</th>
          {!practiceOnly && <><th scope="col">AVG</th><th scope="col" aria-label="Percentile">PCT</th></>}
        </tr>
      </thead>
      <tbody>
        {rows.map(row => (
          <ScoreBreakdownRow peers key={row.pitchNumber} number={row.pitchNumber} columns={practiceOnly ? 2 : 4}
            active={active} select={select} data={practiceOnly ? null : row.distribution ?? null}
            detail={practiceOnly || row.liveDetail === undefined ? null : typeof row.liveDetail === 'string'
              ? <p className="your-nine-distribution-unavailable" role="status">{row.liveDetail}</p>
              : <DailyNineAtBatDistribution presentation={row.liveDetail} />}
            className={`your-nine-stat-row your-nine-row-${practiceOnly ? 'pending' : row.status}`} label={row.accessibleLabel}
            name={row.revealed ? <span className="your-nine-answer">{row.player}</span> : row.player}>
            <td className="your-nine-stat-points">{row.score}</td>
            {!practiceOnly && <>
              <td className="your-nine-stat-average">{row.comparison?.average ?? '—'}</td>
              <td className="your-nine-beat">{row.comparison?.percentile ?? '—'}</td>
            </>}
          </ScoreBreakdownRow>
        ))}
      </tbody>
    </table>
  );
}
