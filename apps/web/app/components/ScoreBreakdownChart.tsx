import { ScoreDistribution } from './presentation/ScoreDistribution';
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
  const sample = data.total.toLocaleString() + ' ' + unit + (data.total === 1 ? '' : 's');
  const rows = data.bars.map(({ points, count, selected }) => {
    const pct = count * 100 / data.total;
    const percent = pct > 0 && pct < 1 ? '<1' : pct < 100 && pct > 99 ? '>99' : Math.round(pct);
    const description = `${points} points (${outcomes[points]}): ${count} result${count === 1 ? '' : 's'}, ${percent}%${selected ? ', your score' : ''}`;
    return {
      score: points + (points === 1 ? ' pt' : ' pts'), selected, description,
      width: pct + '%', title: count + ' of ' + data.total, percent: percent + '%',
    };
  });
  return <ScoreDistribution id={id} label={label} sample={sample} rows={rows} />;
}
