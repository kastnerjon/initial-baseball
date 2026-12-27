import React from 'react';
import type { ScoreBars } from '../atBatBars';

const outcomes: Readonly<Record<number, string>> = { 4: 'HR', 3: '3B', 2: '2B', 1: '1B', 0.5: 'BB', 0: 'K' };

/** The personal result marks a bucket. It is never added to the peer sample. */
export function ScoreBreakdownChart({ data, label, id, peers = false }: {
  data: ScoreBars;
  label: string;
  id?: string;
  peers?: boolean;
}) {
  const unit = peers ? 'other result' : 'play';
  return <section id={id} aria-label={label} className="ab-chart">
    <div className="ab-caption"><strong>Score distribution</strong>
      <span>{data.total.toLocaleString()} {unit}{data.total === 1 ? '' : 's'}</span>
    </div>
    {data.bars.map(({ points, count, selected }) => {
      const pct = count * 100 / data.total;
      const percent = pct > 0 && pct < 1 ? '<1' : pct < 100 && pct > 99 ? '>99' : Math.round(pct);
      const description = `${points} points (${outcomes[points]}): ${count} result${count === 1 ? '' : 's'}, ${percent}%${selected ? ', your score' : ''}`;
      return <div key={points} className="ab-bar" data-own={selected || undefined} role="img" aria-label={description}>
        <span>{points} {points === 1 ? 'pt' : 'pts'}{selected && <b> · You</b>}</span>
        <span className="ab-track" aria-hidden="true"><i style={{ width: pct + '%' }}/></span>
        <span title={count + ' of ' + data.total}>{percent}%</span>
      </div>;
    })}
  </section>;
}
