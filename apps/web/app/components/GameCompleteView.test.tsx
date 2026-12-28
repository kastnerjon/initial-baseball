import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DailyShareResult } from '@initial-baseball/shared';
import { formatDailyShareText } from '@initial-baseball/engine';
import { DailyActiveHintsRecovery, GameCompleteView } from './GameCompleteView';

(globalThis as Record<string, unknown>).React = React;

const shareText = [
  'Daily Nine #146',
  'by Initial Baseball',
  '',
  '41/63 PTS · 2 K',
  '',
  'JR: HR',
  '',
  'https://example.test/',
].join('\n');

const shareResult: DailyShareResult = {
  rulesetVersion: 'points-v3',
  summary: { runs: 5, hits: 7, outs: 2, strikeouts: 2, completed: true },
  points: { points: 41, maximumPoints: 63, atBatsCompleted: 9, totalAtBats: 9, completed: true },
  puzzleNumber: 146,
  pitchLines: [{ initials: 'JR', outcome: 'HR' }],
  url: 'https://example.test/',
};

describe('Recovery is restricted to actual saved-game restore failures', () => {
  it('does not expose an ordinary completed-game reset', () => {
    const html = renderToStaticMarkup(<GameCompleteView shareResult={shareResult} shareText={shareText} />);
    expect(html).not.toContain('Game recovery');
    expect(html).not.toContain('Reset local game');
  });
  it('retains error recovery but does not offer reset while restoring', () => {
    const pending = renderToStaticMarkup(<DailyActiveHintsRecovery pending error={null} onReset={() => undefined} />);
    expect(pending).not.toContain('Reset today');
    const failed = renderToStaticMarkup(<DailyActiveHintsRecovery pending={false} error="Restore failed" onReset={() => undefined} />);
    expect(failed).toContain('Restore failed');
    expect(failed).toContain('Reset today’s game');
  });
});

describe('Completed scorecard section order', () => {
  it('shows an always-visible summary and share panel, collapsed scorecard and leaderboard, and the nested final histogram', () => {
    const html = renderToStaticMarkup(<GameCompleteView
      shareResult={{ ...shareResult, rulesetVersion: 'points-v4',
        points: { points: 4, maximumPoints: 36, atBatsCompleted: 9, totalAtBats: 9, completed: true } }}
      shareText={shareText}
      comparison={{ status: 'loading', ownPoints: 4 }}
      atBatPoints={{ 1: 4 }}
      leaderboard={{ puzzle: { id: 'daily-146', puzzleDate: '2026-10-11', puzzleNumber: 146 },
        completedAtBats: [], attemptId: null }}
    />);
    const positions = ['aria-label="Summary"', 'Your results', 'At-bat scores', 'Final score distribution', 'aria-label="Leaderboard"', 'aria-label="Share Result"'].map(label => html.indexOf(label));
    expect(positions.every(pos => pos >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(html).not.toContain('At-Bat Score Distribution');
    expect(html).not.toContain('aria-expanded="true"');
    const share = html.slice(positions[positions.length - 1]);
    expect(share).toContain('<h2 class="your-nine-heading">Share Result</h2>');
    expect(share).not.toContain('aria-expanded=');
    expect(share).not.toContain(' hidden');
    expect(share).toContain('share-card-panel');
    expect(share).toContain('share-text-lead');
    expect(share).toContain('share-copy-inline');
    expect(share).not.toContain('share-card-header');
    expect(html).toContain('your-nine-completed');
    expect(html).toContain('<span class="your-nine-heading">Your results</span>');
    expect(html).not.toContain('Result saved.');
    expect(html).toContain("Today&#x27;s Top 10");
    expect(html).not.toContain('your-nine-ab');
    expect(html).not.toContain('your-nine-total');
    expect(html).not.toContain('completed-comparison-extra');
  });
});

describe('GameCompleteView comparison', () => {
  it('keeps the named edition title through scorecard comparison formatting and copying', () => {
    const namedResult: DailyShareResult = {
      ...shareResult, rulesetVersion: 'points-v4', puzzleNumber: 235,
      points: { points: 4, maximumPoints: 36, atBatsCompleted: 9, totalAtBats: 9, completed: true },
      url: 'https://example.test/daily/editions/daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08?date=2026-12-17',
    };
    const namedText = formatDailyShareText(namedResult, 'Appreciated Mets');
    const html = renderToStaticMarkup(<GameCompleteView shareResult={namedResult} shareText={namedText}
      comparison={{ status: 'success', ownPoints: 4, completedGameCount: 3,
        averageTotalPoints: 2, strictLowerFinishRate: 1, inclusiveFinishPercentile: 1 }}
      atBatPoints={{ 1: 4 }} />);
    expect(html).toContain('Appreciated Mets\nby Initial Baseball');
    expect(html).toContain('4 PTS • AVG 2.0 • 100th Percentile');
    expect(html).toContain(namedResult.url);
    expect(html).not.toContain('Daily Nine #235');
  });
  it('shows small daily number and exactly three stat cards without Game Complete', () => {
    const html = render({ status: 'loading', ownPoints: 41 });
    expect(html).toContain('Daily #146');
    expect(html).not.toContain('Game Complete');
    expect(html).toContain('>Final Score</span>');
    expect(html).toContain('>Average</span>');
    expect(html).toContain('>Beat</span>');
    expect((html.match(/class="completed-comparison-tile/g) ?? []).length).toBe(3);
  });

  it('retains Classic completion without Daily Nine comparison tiles', () => {
    const html = renderToStaticMarkup(
      <GameCompleteView shareResult={{ ...shareResult, rulesetVersion: 'classic-inning-v1' }} shareText={shareText} />,
    );
    expect(html).toContain('Game Complete');
    expect(html).not.toContain('completed-comparison-metrics');
    expect(html).toContain('5 R');
  });

  it('keeps unavailable comparisons as dashes', () => {
    const html = render({ status: 'unavailable', ownPoints: 41 });
    expect((html.match(/>—<\/strong>/g) ?? []).length).toBe(2);
    expect(html).toContain('Comparison unavailable');
  });

  it('shows personal points without baseball-summary residue while comparison loads', () => {
    const html = render({ status: 'loading', ownPoints: 41 });

    expect(html).toContain('>41</strong>');
    expect(html).not.toContain('41/63 PTS');
    expect(html).not.toContain('9/9 AB');
    expect(html).not.toContain('2 K');
    expect(html).not.toContain('>YOU<');
    expect(html).toContain('Loading comparison…');
    expect(html).toContain('Share');
  });

  it('shows completed-game AVG and strict-lower BEAT with one other result', () => {
    const html = render({
      status: 'success',
      ownPoints: 41,
      completedGameCount: 1,
      averageTotalPoints: 35,
      strictLowerFinishRate: 1,
    });

    expect(html).toContain('>41</strong>');
    expect(html).toContain('>35.0</strong>');
    expect(html).toContain('>100%</strong>');
    expect(html).toContain('Above AVG');
    expect(html).toContain('completed-comparison-performance-above');
    expect(html).toContain("1 other completed result");
  });

  it('renders AVG ties as red/not-above while strict-lower BEAT remains zero', () => {
    const html = render({
      status: 'success',
      ownPoints: 35,
      completedGameCount: 1,
      averageTotalPoints: 35,
      strictLowerFinishRate: 0,
    });

    expect(html).toContain('>35.0</strong>');
    expect(html).toContain('>0%</strong>');
    expect(html).toContain('At or below AVG');
    expect(html).toContain('completed-comparison-performance-at-or-below');
  });

  it('hides resolved player names by default in the detailed Scoreboard and keeps sharing spoiler-safe', () => {
    const html = render(
      { status: 'loading', ownPoints: 41 },
      { 1: 'Jackie Robinson' },
    );

    expect(html).toContain('Player');
    expect(html).toContain('Reveal answers');
    expect(html).not.toContain('Jackie Robinson');
    expect(html).toContain('JR');
    expect(html).not.toContain('JR: Jackie Robinson');
  });

  it('shows 100th Percentile for a tied perfect v4 score without leaking answers or BEAT', () => {
    const html = renderToStaticMarkup(<GameCompleteView
      shareResult={{
        ...shareResult, rulesetVersion: 'points-v4', puzzleNumber: 165,
        points: { points: 36, maximumPoints: 36, atBatsCompleted: 9, totalAtBats: 9, completed: true },
      }}
      shareText={shareText}
      comparison={{ status: 'success', ownPoints: 36, completedGameCount: 3,
        averageTotalPoints: 36, strictLowerFinishRate: 0, inclusiveFinishPercentile: 1 }}
      scorecardAnswers={{ 1: 'Jackie Robinson' }}
      atBatPoints={{ 1: 4 }}
    />);
    expect(html).toContain('>Percentile</span>');
    expect(html).toContain('>100th</strong>');
    expect(html).not.toContain('At or below AVG');
    expect(html).not.toContain('Compared with 3 other completed results.');
    expect(html).not.toContain('completed-comparison-note');
    expect(html).toContain('>36.0</strong>');
    expect(html).not.toContain('>Beat</span>');
    expect(html).not.toContain('BEAT 0%');
    expect(html).not.toContain('Jackie Robinson');
  });

  it('preserves comparison status messages when current results have no usable peer average', () => {
    const cases: [NonNullable<Parameters<typeof GameCompleteView>[0]['comparison']>, string][] = [
      [{ status: 'loading', ownPoints: 4 }, 'Loading comparison…'],
      [{ status: 'unavailable', ownPoints: 4 }, 'Comparison unavailable'],
      [{ status: 'success', ownPoints: 4, completedGameCount: 0,
        averageTotalPoints: null, strictLowerFinishRate: null }, 'Waiting for another completed result'],
      [{ status: 'success', ownPoints: 4, completedGameCount: 2,
        averageTotalPoints: null, strictLowerFinishRate: null }, 'Comparison unavailable'],
    ];
    for (const [comparison, message] of cases) {
      const html = renderToStaticMarkup(<GameCompleteView
        shareResult={{ ...shareResult, rulesetVersion: 'points-v4',
          points: { points: 4, maximumPoints: 36, atBatsCompleted: 9, totalAtBats: 9, completed: true } }}
        shareText={shareText}
        comparison={comparison}
      />);
      expect(html).toContain('completed-comparison-note');
      expect(html).toContain(message);
      expect(html).toContain('>4</strong>');
    }
  });

  it('uses only Your Nine in points-v4 completion and preserves the spoiler-safe share card', () => {
    const html = renderToStaticMarkup(
      <GameCompleteView
        shareResult={{
          ...shareResult, rulesetVersion: 'points-v4',
          points: { points: 4, maximumPoints: 36, atBatsCompleted: 9, totalAtBats: 9, completed: true },
        }}
        shareText={shareText}
        scorecardAnswers={{ 1: 'Jackie Robinson' }}
        atBatPoints={{ 1: 4 }}
        comparison={{ status: 'loading', ownPoints: 4 }}
        inningScoreboard={{
          columns: [], totalUser: { display: '4', accessibleLabel: 'Total 4' },
          totalAverage: { display: '—', accessibleLabel: 'Unavailable' },
        }}
      />,
    );
    expect(html).toContain('Your results');
    expect(html).toContain('Reveal players');
    expect(html).not.toContain('1 of 9 completed');
    expect(html).not.toContain('Daily Nine scoreboard');
    expect(html).not.toContain('Daily Nine detailed scoreboard');
    expect(html).not.toContain('Jackie Robinson');
    expect(html).toContain('Spoiler-free share card');
    expect(html).toContain('Final Score');
  });

  it('keeps the existing top inning scoreboard before the new bottom scoreboard', () => {
    const html = renderToStaticMarkup(
      <GameCompleteView
        shareResult={shareResult}
        shareText={shareText}
        comparison={{ status: 'loading', ownPoints: 41 }}
        inningScoreboard={{
          columns: [{
            atBatNumber: 1,
            initials: 'JR',
            current: false,
            user: { display: '4', accessibleLabel: 'Your score for at-bat 1: 4' },
            average: { display: '3.5', accessibleLabel: 'At-bat 1 average: 3.5' },
          }],
          totalUser: { display: '41', accessibleLabel: 'Your total score: 41' },
          totalAverage: { display: '—', accessibleLabel: 'Completed-game average is loading' },
        }}
      />,
    );

    expect(html).toContain('Daily Nine scoreboard');
    expect(html.indexOf('Daily Nine scoreboard')).toBeLessThan(html.indexOf('Daily Nine detailed scoreboard'));
    expect(html).not.toContain('aria-current="step"');
  });

  it('degrades comparison failure without removing personal points', () => {
    const html = render({ status: 'unavailable', ownPoints: 41 });

    expect(html).toContain('Comparison unavailable');
    expect(html).toContain('>41</strong>');
    expect(html).not.toContain('41/63 PTS');
    expect(html).not.toContain('2 K');
    expect(html).toContain('Daily Nine detailed scoreboard');
  });
});



describe('practice-only completion suppresses unavailable competitive comparisons', () => {
  it('retains earned v4 points and Your Nine without loading histograms, AVG or percentile', () => {
    const html = renderToStaticMarkup(<GameCompleteView
      practiceOnly
      shareResult={{ ...shareResult, rulesetVersion: 'points-v4',
        points: { points: 4, maximumPoints: 36, atBatsCompleted: 9,
          totalAtBats: 9, completed: true } }}
      shareText={shareText}
      comparison={{ status: 'idle' }}
      atBatPoints={{ 1: 4 }}
      scorecardAnswers={{ 1: 'Private completed answer' }}
      leaderboard={{ puzzle: { id: 'primary', puzzleDate: '2026-10-11', puzzleNumber: 146 },
        completedAtBats: [], attemptId: null }}
    />);
    expect(html).toContain('Practice final score');
    expect(html).toContain('4 PTS');
    expect(html).toContain('Your results');
    expect(html).toContain('Reveal players');
    expect(html).not.toContain('Private completed answer');
    expect(html).not.toContain('Loading comparison');
    expect(html).not.toContain('Loading score distribution');
    expect(html).not.toContain('Final Score Distribution');
    expect(html).not.toContain('At-Bat Score Distribution');
    expect(html).not.toContain('Top 10');
    expect(html).not.toContain('Percentile');
    expect(html).not.toContain('AVG');
  });

  it('keeps personal points but suppresses unavailable comparison columns in legacy points practice', () => {
    const html = renderToStaticMarkup(<GameCompleteView
      practiceOnly
      shareResult={shareResult}
      shareText={shareText}
      comparison={{ status: 'idle' }}
      atBatPoints={{ 1: 4 }}
    />);
    expect(html).toContain('Practice final score');
    expect(html).toContain('41 PTS');
    expect(html).toContain('Daily Nine detailed scoreboard');
    expect(html).not.toContain('>AVG</th>');
    expect(html).not.toContain('BEAT %');
    expect(html).not.toContain('Loading score distribution');
  });
});

function render(
  comparison: NonNullable<Parameters<typeof GameCompleteView>[0]['comparison']>,
  scorecardAnswers: NonNullable<Parameters<typeof GameCompleteView>[0]['scorecardAnswers']> = {},
): string {
  return renderToStaticMarkup(
    <GameCompleteView
      shareResult={shareResult}
      shareText={shareText}
      comparison={comparison}
      scorecardAnswers={scorecardAnswers}
    />,
  );
}
