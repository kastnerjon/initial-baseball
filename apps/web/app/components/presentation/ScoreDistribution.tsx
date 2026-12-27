// CI_DISPLAY_ONLY
import type { JSX } from 'react';
/** @jsxRuntime automatic */

type Props = Readonly<{
  id: string | undefined;
  label: string;
  sample: string;
  rows: readonly Readonly<{
    score: string;
    description: string;
    selected: boolean;
    width: string;
    title: string;
    percent: string;
  }>[];
}>;

export function ScoreDistribution({ id, label, sample, rows }: Props): JSX.Element {
  return (
    <section id={id} aria-label={label} className="ab-chart">
      <div className="ab-caption"><strong>Score distribution</strong><span>{sample}</span></div>
      {rows.map(row => (
        <div key={row.score} className="ab-bar" data-own={row.selected || undefined} role="img" aria-label={row.description}>
          <span>{row.score}{row.selected && <b> · You</b>}</span>
          <span className="ab-track" aria-hidden="true"><i style={{ width: row.width }}/></span>
          <span title={row.title}>{row.percent}</span>
        </div>
      ))}
    </section>
  );
}
