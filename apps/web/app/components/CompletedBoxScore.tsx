'use client';
import React,{useState,type JSX} from 'react';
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
  status: 'pending' | 'above' | 'at-or-below';
  distribution?: ScoreBars|null;
  comparison: Readonly<{ average: string; percentile: string }> | null;
}>;

export function CompletedBoxScore({ rows, practiceOnly }: {
  rows: readonly CompletedBoxScoreRow[];
  practiceOnly: boolean;
}): JSX.Element {
  const [active,select]=useState<number|null>(null);
  return (
    <table className="your-nine-stat-sheet" aria-label="Your Nine box score">
      <thead>
        <tr>
          <th scope="col">Player</th>
          <th scope="col">PTS</th>
          {!practiceOnly && <><th scope="col">AVG</th><th scope="col" aria-label="Percentile">PCT</th></>}
        </tr>
      </thead>
      <tbody>
        {rows.map(row => (
          <ScoreBreakdownRow key={row.pitchNumber} number={row.pitchNumber} columns={4}
            active={active} select={select} data={practiceOnly?null:row.distribution??null}
            className={`your-nine-stat-row your-nine-row-${row.status}`} label={row.accessibleLabel}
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
