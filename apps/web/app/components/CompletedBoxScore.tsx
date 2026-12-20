import type { JSX } from 'react';

/** Display-only data, already authorized and formatted by the shared scorecard.
 * No raw answers, comparison payloads, gameplay state or callbacks cross this boundary. */
export type CompletedBoxScoreRow = Readonly<{
  pitchNumber: number;
  player: string;
  revealed: boolean;
  accessibleLabel: string;
  score: string;
  status: 'pending' | 'above' | 'at-or-below';
  comparison: Readonly<{ average: string; percentile: string }> | null;
}>;

export function CompletedBoxScore({ rows, practiceOnly }: {
  rows: readonly CompletedBoxScoreRow[];
  practiceOnly: boolean;
}): JSX.Element {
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
          <tr key={row.pitchNumber} className={`your-nine-stat-row your-nine-row-${row.status}`}>
            <th scope="row" aria-label={row.accessibleLabel}>
              {row.revealed ? <span className="your-nine-answer">{row.player}</span> : row.player}
            </th>
            <td className="your-nine-stat-points">{row.score}</td>
            {!practiceOnly && <>
              <td className="your-nine-stat-average">{row.comparison?.average ?? '—'}</td>
              <td className="your-nine-beat">{row.comparison?.percentile ?? '—'}</td>
            </>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
