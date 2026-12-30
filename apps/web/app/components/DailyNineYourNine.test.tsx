import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DailyNineYourNine, DailyNineYourNineRows, type DailyNineYourNineProps } from './DailyNineYourNine';

(globalThis as Record<string, unknown>).React = React;

const props: DailyNineYourNineProps = {
  rows: [
    { pitchNumber: 1, initials: 'BH', outcome: '2B', score: '2', average: '1.3', beat: '50%' },
    { pitchNumber: 2, initials: 'KGJ', outcome: 'HR', score: '4', average: '2.1', beat: '83%' },
    { pitchNumber: 3, initials: 'DS', outcome: 'K', score: '0', average: '0.0', beat: '0%' },
    { pitchNumber: 4, initials: 'DW', outcome: 'BB', score: '0.5', average: '—', beat: '—' },
  ],
  answers: {
    1: 'Bryce Harper',
    2: 'Ken Griffey Jr.',
    3: 'Dave Stieb',
    4: 'Doug Waechter',
    5: 'Future answer must not appear',
  },
  points: { 1: 2, 2: 4, 3: 0, 4: 0.5 },
  comparisons: {
    1: { status: 'success', resolvedAtBatCount: 2, averagePoints: 1.25,
      rulesetVersion: 'points-v4', scoreHistogram: [0, 1, 0, 0, 1, 0, 0, 0, 0] },
    2: { status: 'success', resolvedAtBatCount: 3, averagePoints: 2.1 },
    3: { status: 'success', resolvedAtBatCount: 1, averagePoints: 0 },
    4: { status: 'unavailable' },
  },
  totalPoints: 6.5,
  puzzleNumber: 164,
  totalAtBats: 9,
  currentAtBatNumber: 5,
  currentAtBatInitials: 'AR',
};

describe('Daily Nine Your Nine presentation', () => {
  it('uses the final box score columns for terminal at-bats while retaining progress and outcomes', () => {
    const html = renderToStaticMarkup(<DailyNineYourNine {...props} />);
    expect(html).not.toContain('<span class="your-nine-heading">Your Nine</span>');
    expect(html).not.toContain('DAILY #164');
    expect(html).toContain('6.5');
    expect(html).toContain('4 of 9 completed');
    expect(html).toContain('2B');
    expect(html).toContain('HR');
    expect(html).toContain('K');
    expect(html).toContain('BB');
    expect(html).toContain('class="your-nine-stat-average">1.3</td>');
    expect(html).toContain('class="your-nine-beat">100th</td>');
    expect(html).toContain('class="your-nine-beat">—</td>');
    expect(html).not.toContain('BEAT');
    expect(html).not.toContain('your-nine-track');
    expect(html).not.toContain('your-nine-expand-icon');
    expect(html).toContain('role="switch"');
    expect(html).not.toContain('checked=""');
    expect(html).toContain('<table class="your-nine-stat-sheet"');
    expect(html.match(/class="your-nine-stat-row /g)).toHaveLength(4);
    expect(html.indexOf('</table>')).toBeLessThan(html.indexOf('NOW BATTING'));
    expect(html).not.toContain('daily-nine-detail-card');
    expect(html).toContain('NOW BATTING');
    expect(html).toContain('AR');
    expect(html).not.toContain('06–09');
  });

  it('uses compact at-bat text as the default-collapsed keyboard-operable scorecard toggle', () => {
    const html = renderToStaticMarkup(<DailyNineYourNine {...props} />);
    const panelId = html.match(/class="your-nine-header" aria-label="[^"]+" aria-expanded="false" aria-controls="([^"]+)"/)?.[1];
    expect(panelId).toBeTruthy();
    expect(html).toContain(`id="${panelId}" class="your-nine-body"`);
    expect(html).toContain('<h2 class="your-nine-header-heading"><button');
    expect(html).not.toContain('<span class="your-nine-heading">Your Nine</span>');
    expect(html).toContain('class="your-nine-disclosure-icon" aria-hidden="true">⌄</span>');
    expect(html).toContain('aria-label="Scorecard, 4 of 9 completed, At bat 5 of 9, expand"');
    expect(html).toContain('At bat 5 of 9');
    expect(html).not.toContain('at-bat-progress-step--');
    expect(html).not.toContain('your-nine-live-points');
    expect(html).toContain('aria-label="Current at-bat average: unavailable"');
    expect(html).toContain('6.5');
    expect(html).toContain('4 of 9 completed');
    expect(html).toContain('Reveal players');
    const css = readFileSync(new URL('../daily-your-nine.css', import.meta.url), 'utf8');
    expect(css).toContain('.your-nine-body[hidden] { display: none; }');
  });

  it('keeps the current at-bat AVG but hides game AVG and reveal before the first result', () => {
    const html = renderToStaticMarkup(<DailyNineYourNine {...props}
      rows={[]} points={{}} totalPoints={0} currentAtBatNumber={1}
      completedComparison={{
        status: 'success', ownPoints: null, completedGameCount: 1,
        averageTotalPoints: 18.45, strictLowerFinishRate: null,
      }} />);
    expect(html).toContain('aria-label="Current at-bat average: 1.3 points"');
    expect(html).toContain('At bat 1 of 9');
    expect(html).not.toContain('GAME AVG');
    expect(html).not.toContain('Reveal players');
    expect(html).not.toContain('Upcoming');
    expect(html).not.toContain('0th Percentile');
    expect(html).toContain('0 of 9 completed');
    expect(html).not.toContain('your-nine-stat-sheet');
  });

  it('shows current strikes in the active scorecard only', () => {
    const active = renderToStaticMarkup(<DailyNineYourNine {...props} strikeCount={2} />);
    expect(active).toContain('aria-label="2 of 3 strikes"');
    expect(active.indexOf('At bat 5 of 9')).toBeLessThan(active.indexOf('2 of 3 strikes'));
    expect(active.indexOf('Current at-bat average')).toBeLessThan(active.indexOf('2 of 3 strikes'));
    const resolved = renderToStaticMarkup(<DailyNineYourNine {...props} currentAtBatNumber={null} strikeCount={3} />);
    expect(resolved).not.toContain('of 3 strikes');
  });

  it('keeps the at-bat header and expanded total on the resolved at-bat without a now-batting row', () => {
    const html = renderToStaticMarkup(<DailyNineYourNine {...props} currentAtBatNumber={null} />);
    expect(html).toContain('At bat 4 of 9');
    expect(html).not.toContain('your-nine-current-average');
    expect(html).toContain('6.5 PTS');
    expect(html).toContain('4 of 9 completed');
    expect(html).not.toContain('NOW BATTING');
  });

  it('uses only the exact current pitch average and distinguishes actual zero from absent comparisons', () => {
    for (const [state, label] of [
      [{status:'success', resolvedAtBatCount: 3, averagePoints: 1.84}, '1.8 points'],
      [{status:'success', resolvedAtBatCount: 2, averagePoints: 0}, '0.0 points'],
      [{status:'success', resolvedAtBatCount: 0, averagePoints: null}, 'unavailable'],
      [{status:'loading'}, 'unavailable'],
      [{status:'unavailable'}, 'unavailable'],
    ] as const) {
      const html = renderToStaticMarkup(<DailyNineYourNine {...props} comparisons={{...props.comparisons, 5: state}} strikeCount={1} />);
      expect(html).toContain(`aria-label="Current at-bat average: ${label}"`);
      expect(html).not.toContain('Future answer must not appear');
    }
    const practice = renderToStaticMarkup(<DailyNineYourNine {...props} practiceOnly comparisons={{5:{status:'success',resolvedAtBatCount:3,averagePoints:2}}} />);
    expect(practice).not.toContain('your-nine-current-average');
  });

  it('does not duplicate whole-game AVG in the completed results header', () => {
    const completedProps: DailyNineYourNineProps = { ...props };
    delete completedProps.currentAtBatNumber;
    const html = renderToStaticMarkup(<DailyNineYourNine {...completedProps}
      completedComparison={{
        status: 'success', ownPoints: 6.5, completedGameCount: 1,
        averageTotalPoints: 18.45, strictLowerFinishRate: 0,
      }} />);
    expect(html).not.toContain('GAME AVG');
  });

  it('makes completed rows keyboard-accessible expanders without showing charts by default', () => {
    const html = renderToStaticMarkup(<DailyNineYourNine {...props} />);
    expect((html.match(/class="ab-toggle"/g) ?? []).length).toBe(4);
    expect((html.match(/aria-expanded="false"/g) ?? []).length).toBe(5);
    expect(html).toContain('100th percentile, score distribution');
    expect(html).toContain('average 1.3 points, 100th percentile');
    expect(html).toContain('average unavailable, percentile unavailable');
    expect(html).not.toContain('class="ab-chart"');
    expect(html).not.toContain('your-nine-distribution"');
    expect(html).not.toContain('Future answer must not appear');
    expect(html).toContain('At bat 5 of 9');
    expect(html).not.toContain('At-bat 5: AR');
  });

  it('uses the same column order and row values before and after the final results transition', () => {
    const { currentAtBatNumber, currentAtBatInitials, ...common } = props;
    const active = renderToStaticMarkup(<DailyNineYourNine {...props} currentAtBatNumber={null} />);
    const finished = renderToStaticMarkup(<DailyNineYourNine {...common} completedRefined />);
    const cells = (html: string) => html.match(/<table[\s\S]*?<\/table>/)![0]
      .replace(/<[^>]*>/g, '|').split('|').filter(Boolean);
    expect(cells(active)).toEqual(cells(finished));
    expect(cells(active).slice(0, 8)).toEqual(['Player', 'PTS', 'AVG', 'PCT', 'BH', '2', '1.3', '100th']);
    expect(active).not.toContain('NOW BATTING');
    expect(active).not.toContain('05–09');
    expect(finished).not.toContain('Upcoming');
  });

  it('expands an AB with consistent tie-inclusive percentile in its row and histogram', () => {
    const html = renderToStaticMarkup(<DailyNineYourNineRows {...props}
      initialExpandedAtBat={1}
      comparisons={{
        ...props.comparisons,
        1: {
          status: 'success', resolvedAtBatCount: 2, averagePoints: 1.5,
          rulesetVersion: 'points-v4',
          scoreHistogram: [0, 0, 1, 0, 1, 0, 0, 0, 0],
        },
      }}
      revealPlayers={false} />);
    expect((html.match(/aria-expanded="true"/g) ?? []).length).toBe(1);
    expect((html.match(/aria-expanded="false"/g) ?? []).length).toBe(3);
    expect(html).toContain('aria-controls=');
    expect(html).toContain('At-bat 1 score distribution');
    expect(html).toContain('class="ab-chart"');
    expect(html).toContain('2 other results');
    expect(html).toContain('100th Percentile · Your score was at or above 100% of other results (ties count).');
    expect((html.match(/class="ab-bar"/g) ?? []).length).toBe(6);
    expect(html).toContain('2 points (2B): 1 result, 50%, your score');
    expect(html).toContain('title="1 of 2">50%</span>');
    expect(html).not.toContain('at-bat-distribution-column');
    expect(html).toContain('2 pts<b> · You</b>');
    expect(html).not.toContain('BEAT');
    expect(html).not.toContain('Bryce Harper');
    expect(html).not.toContain('Future answer must not appear');
  });

  it('shows a factual unavailable state for missing histograms, rather than invented bars', () => {
    const html = renderToStaticMarkup(<DailyNineYourNineRows {...props} initialExpandedAtBat={4} revealPlayers={false} />);
    expect(html).toContain('Score distribution unavailable for this at-bat');
    expect(html).not.toContain('class="ab-chart"');
    expect(html).not.toContain('Future answer must not appear');
  });

  it('retains loading and empty feedback inside live rows without made-up bars', () => {
    const render = (state: DailyNineYourNineProps['comparisons'][number]) =>
      renderToStaticMarkup(<DailyNineYourNineRows {...props} comparisons={{ 1: state }}
        initialExpandedAtBat={1} revealPlayers={false} />);
    const loading = render({ status: 'loading' });
    const empty = render({ status: 'success', averagePoints: null, resolvedAtBatCount: 0 });
    expect(loading).toContain('Loading score distribution');
    expect(empty).toContain('Waiting for another player');
    expect(loading + empty).not.toContain('class="ab-chart"');
  });

  it('never serializes resolved names when the player toggle is off', () => {
    const html = renderToStaticMarkup(<DailyNineYourNine {...props} />);
    expect(html).toContain('Reveal players');
    expect(html).not.toContain('Bryce Harper');
    expect(html).not.toContain('Ken Griffey Jr.');
    expect(html).not.toContain('Future answer must not appear');
  });

  it('replaces initials only for existing terminal rows with authorized names', () => {
    const html = renderToStaticMarkup(<DailyNineYourNineRows {...props} revealPlayers />);
    expect(html).toContain('class="your-nine-answer">Bryce Harper</span>');
    expect(html).toContain('class="your-nine-answer">Ken Griffey Jr.</span>');
    expect(html).toContain('AR');
    expect(html).not.toContain('Future answer must not appear');
  });

  it('retains initials when a legacy saved result lacks an authorized name', () => {
    const html = renderToStaticMarkup(
      <DailyNineYourNineRows {...props} answers={{ 1: 'Bryce Harper' }} revealPlayers />,
    );
    expect(html).toContain('>KGJ</button>');
    expect(html).not.toContain('Answer unavailable');
  });

  it('renders only the current batter without disclosing future players or preemptively granting points', () => {
    const html = renderToStaticMarkup(
      <DailyNineYourNine {...props} rows={[]} points={{}} totalPoints={0}
        currentAtBatNumber={1} currentAtBatInitials="BH" />,
    );
    expect(html).toContain('0 of 9 completed');
    expect(html).not.toContain('your-nine-stat-sheet');
    expect(html).toContain('NOW BATTING');
    expect(html).not.toContain('02–09');
    expect(html).not.toContain('2B');
    expect(html).not.toContain('Bryce Harper');
    expect(html).not.toContain('KGJ');
  });

  it('colors close comparisons using unrounded AVG rather than the rounded display value', () => {
    const html = renderToStaticMarkup(
      <DailyNineYourNineRows {...props}
        rows={[{ pitchNumber: 1, initials: 'BH', outcome: 'BB', score: '0.5', average: '0.5', beat: '50%' }]}
        points={{ 1: 0.5 }}
        comparisons={{ 1: { status: 'success', resolvedAtBatCount: 100, averagePoints: 0.49 } }}
        revealPlayers={false} />,
    );
    expect(html).toContain('your-nine-row-above');
    expect(html).not.toContain('your-nine-row-below');
  });

  it('keeps perfect ties neutral and never treats a future name as a resolved one', () => {
    const html = renderToStaticMarkup(<DailyNineYourNine {...props}
      answers={{ 5: 'Future' }} comparisons={{
        2: { status: 'success', resolvedAtBatCount: 1, averagePoints: 4,
          rulesetVersion: 'points-v4', scoreHistogram: [0,0,0,0,0,0,0,0,1] },
        4: { status: 'success', resolvedAtBatCount: 1, averagePoints: 1 },
      }} />);
    expect(html).not.toContain('Reveal players');
    expect(html).not.toContain('Future');
    expect(html).toMatch(/your-nine-row-tied[^]*?4<\/td>[^]*?100th<\/td>/);
    expect(html.match(/your-nine-row-below/g)).toHaveLength(1);
    expect(html.match(/4 of 9 completed/g)).toHaveLength(1);
  });

  it('shows all nine results at completion without an active or upcoming row', () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({
      pitchNumber: i + 1, initials: 'AA', outcome: 'HR' as const,
      score: '4', average: '2.0', beat: '100%',
    }));
    const html = renderToStaticMarkup(<DailyNineYourNine {...props}
      rows={rows} points={Object.fromEntries(rows.map(row => [row.pitchNumber, 4]))}
      comparisons={Object.fromEntries(rows.map(row => [row.pitchNumber, {
        status: 'success' as const, resolvedAtBatCount: 1, averagePoints: 2,
      }]))}
      totalPoints={36} currentAtBatNumber={null} />);
    expect(html).toContain('9 of 9 completed');
    expect((html.match(/class="your-nine-stat-row your-nine-row-above"/g) ?? []).length).toBe(9);
    expect(html).not.toContain('NOW BATTING');
    expect(html).not.toContain('Upcoming');
  });
});


describe('refined completed At-bat scores', () => {
  const { currentAtBatNumber, currentAtBatInitials, ...completed } = props;
  const box = { ...completed, totalAtBats: 4, completedRefined: true };

  it('uses a collapsed table in batting order with exact scores, averages, percentiles and outcome labels', () => {
    const html = renderToStaticMarkup(<DailyNineYourNine {...box}
      completedComparison={{ status:'loading', ownPoints:6.5 }} />);
    expect(html).toContain('your-nine-completed');
    expect(html).toContain('aria-label="At-bat scores"');
    const headers = ['>Player</th>', '>PTS</th>', '>AVG</th>', '>PCT</th>'].map(s => html.indexOf(s));
    expect(headers.every(i => i >= 0)).toBe(true);
    expect(headers).toEqual([...headers].sort((a,b) => a-b));
    expect((html.match(/class="your-nine-stat-row /g) ?? []).length).toBe(4);
    expect(html).toContain('At-bat 1: BH, 2B');
    expect(html).toContain('At-bat 3: DS, K');
    expect(html).toContain('class="your-nine-stat-points">0.5</td>');
    expect(html).toContain('class="your-nine-stat-average">0.0</td>');
    expect(html).toContain('class="your-nine-stat-average">—</td>');
    expect(html).toContain('class="your-nine-beat">100th</td>');
    expect(html).toContain('class="your-nine-beat">—</td>');
    expect(html).toContain('your-nine-row-above');
    expect(html).toContain('your-nine-row-tied');
    expect(html).toContain('your-nine-row-pending');
    for (const removed of ['your-nine-ab"', 'your-nine-total', 'your-nine-track', 'your-nine-fill',
      'your-nine-average-marker', 'your-nine-row-toggle', 'your-nine-expand-icon', 'your-nine-distribution', 'Show score distribution']) {
      expect(html).not.toContain(removed);
    }
    expect(html).toContain('Reveal players');
    expect(html).toContain('Final score distribution');
    expect(html).not.toContain('Bryce Harper');
    expect(html).not.toContain('Future answer must not appear');
    expect((html.match(/aria-expanded="false"/g) ?? []).length).toBe(2);
    expect(html).not.toContain('aria-expanded="true"');
  });

  it('reveals only authorized names instead of initials, with missing-name fallback and controls only for validated rows', () => {
    const html = renderToStaticMarkup(<DailyNineYourNineRows {...box}
      answers={{ 1: 'Bryce Harper', 2: 'Ken Griffey Jr.', 5: 'Future answer must not appear' }}
      revealPlayers initialExpandedAtBat={1} />);
    expect(html).toContain('class="your-nine-answer">Bryce Harper</span>');
    expect(html).toContain('class="your-nine-answer">Ken Griffey Jr.</span>');
    expect(html).toContain('>DS</th>');
    expect(html).not.toContain('>BH</th>');
    expect(html).not.toContain('Future answer must not appear');
    expect(html.match(/class="ab-toggle"/g)).toHaveLength(1);
    expect(html).toContain('At-bat 1: Bryce Harper, 2B, score distribution');
    expect(html).not.toContain('class="ab-chart"');
  });

  it('retains only personal points in completed practice', () => {
    const html = renderToStaticMarkup(<DailyNineYourNineRows {...box}
      practiceOnly revealPlayers={false} />);
    expect(html).toContain('>PTS</th>');
    expect(html).toContain('class="your-nine-stat-points">4</td>');
    expect(html).not.toContain('>AVG</th>');
    expect(html).not.toContain('>PCT</th>');
    expect(html).not.toContain('your-nine-beat');
    expect(html).not.toContain('Bryce Harper');
  });
});

describe('practice-only Your Nine results', () => {
  it('retains personal at-bat and total scores while hiding all competitive comparison widgets', () => {
    const html = renderToStaticMarkup(<DailyNineYourNine
      {...props} practiceOnly comparisons={{}} completedComparison={{ status: 'idle' }}
    />);
    expect(html).toContain('6.5');
    expect(html).toContain('2B');
    expect(html).toContain('class="your-nine-stat-points">4</td>');
    expect(html).toContain('Reveal players');
    expect(html).not.toContain('AVG');
    expect(html).not.toContain('Percentile');
    expect(html).not.toContain('Loading score distribution');
    expect(html).not.toContain('Show score distribution');
    expect(html).not.toContain('class="ab-toggle"');
    expect(html).not.toContain('data-chart=');
    expect(html).not.toContain('>PCT</th>');
    expect(html).not.toContain('Future answer must not appear');
  });

  it('does not expose any distributions even with a stale pre-expanded row selection', () => {
    const html = renderToStaticMarkup(<DailyNineYourNineRows
      {...props} practiceOnly comparisons={{}}
      initialExpandedAtBat={1} revealPlayers={false}
    />);
    expect(html).not.toContain('Loading score distribution');
    expect(html).not.toContain('At-bat 1 score distribution');
    expect(html).not.toContain('AVG 1.3');
    expect(html).not.toContain('Percentile');
    expect(html).toContain('Practice at-bat 1: BH, 2B, 2 points');
    expect(html).not.toContain('Bryce Harper');
  });
});
