import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CompletedBoxScore, type CompletedBoxScoreRow } from './CompletedBoxScore';

(globalThis as Record<string, unknown>).React = React;

const rows: readonly CompletedBoxScoreRow[] = [
  { pitchNumber: 1, player: 'BH', revealed: false, accessibleLabel: 'At-bat 1: BH, 2B',
    score: '2', status: 'above', comparison: { average: '1.3', percentile: '100th' } },
  { pitchNumber: 2, player: 'Ken Griffey Jr.', revealed: true, accessibleLabel: 'At-bat 2: Ken Griffey Jr., BB',
    score: '0.5', status: 'pending', comparison: { average: '—', percentile: '—' } },
  { pitchNumber: 3, player: 'DS', revealed: false, accessibleLabel: 'At-bat 3: DS, K',
    score: '0', status: 'tied', comparison: { average: '0.0', percentile: '100th' } },
];

describe('completed box score display contract', () => {
  it('renders only supplied display values in a static native table', () => {
    const html = renderToStaticMarkup(<CompletedBoxScore rows={rows} practiceOnly={false} />);
    expect(html).toContain('aria-label="At-bat scores"');
    expect(html).toContain('scope="row" aria-label="At-bat 1: BH, 2B">BH</th>');
    expect(html).toContain('class="your-nine-answer">Ken Griffey Jr.</span>');
    expect(html).toContain('class="your-nine-stat-points">0.5</td>');
    expect(html).toContain('class="your-nine-stat-average">0.0</td>');
    expect(html).toContain('class="your-nine-stat-average">—</td>');
    expect(html).toContain('class="your-nine-beat">100th</td>');
    expect(html).toContain('class="your-nine-beat">—</td>');
    expect(html).not.toContain('<button');
    expect(html).not.toContain('aria-expanded');
    expect(html).not.toContain('your-nine-track');
    expect(html.indexOf('>BH</th>')).toBeLessThan(html.indexOf('>Ken Griffey Jr.</span>'));
  });

  it('describes the completed player sample as other results', () => {
    const distribution = { total: 2, bars: [{ points: 2, count: 2, selected: true }] };
    const html = renderToStaticMarkup(<CompletedBoxScore initialExpandedAtBat={1}
      rows={[{ ...rows[0]!, distribution }]} practiceOnly={false} />);
    expect(html).toContain('2 other results');
    expect(html).not.toContain('2 plays');
  });

  it('shows only personal columns for practice even if given stale comparison values', () => {
    const html = renderToStaticMarkup(<CompletedBoxScore rows={rows} practiceOnly />);
    expect(html).toContain('>PTS</th>');
    expect(html).not.toContain('>AVG</th>');
    expect(html).not.toContain('>PCT</th>');
    expect(html).not.toContain('your-nine-beat');
    expect(html).not.toContain('100th');
    expect(html).not.toContain('your-nine-row-above');
    expect(html).toContain('class="your-nine-stat-points">0.5</td>');
  });
});
