import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ActiveDailyNineLeaderboard, DailyNineLeaderboard } from './DailyNineLeaderboard';
import { decodeDailyNineLeaderboard, savedLeaderboardNameMatches } from '../dailyNineLeaderboardClient';
(globalThis as Record<string, unknown>).React = React;
const puzzle = { id: 'daily-2026-10-08-editorial-v1', puzzleDate: '2026-10-08', puzzleNumber: 165 };
describe('Daily Nine leaderboard', () => {
  it('waits for the leaderboard read before offering a name form', () => {
    const eligible = renderToStaticMarkup(<DailyNineLeaderboard puzzle={puzzle} completedAtBats={[]} attemptId="first-attempt" />);
    expect(eligible).toContain('Top 10');
    expect(eligible).toContain('Loading leaderboard');
    expect(eligible).not.toContain('daily-nine-leaderboard-count');
    expect(eligible).not.toContain('Today');
    expect(eligible).toContain('Daily #165');
    expect(eligible).not.toContain('Submit score');
    expect(eligible).not.toContain('<form');
    const replay = renderToStaticMarkup(<DailyNineLeaderboard puzzle={puzzle} completedAtBats={[]} attemptId={null} />);
    expect(replay).not.toContain('Submit score');
    expect(replay).toContain('Replays do not qualify');
  });
  it('shows Top 10 while playing without premature submission or replay messaging', () => {
    const duringPlay = renderToStaticMarkup(<DailyNineLeaderboard puzzle={puzzle} viewOnly />);
    expect(duringPlay).toContain('Top 10</h2>');
    expect(duringPlay).toContain('Only eligible first attempts can be submitted after completion.');
    expect(duringPlay).not.toContain('Submit score');
    expect(duringPlay).not.toContain('Replays do not qualify');
    expect(duringPlay).not.toContain('Your rank:');
  });
  it('uses the same playing and completed leaderboard UI without a browser submission ID for official editions', () => {
    const edition = { ...puzzle, id: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08' };
    const playing = renderToStaticMarkup(<DailyNineLeaderboard puzzle={edition} officialEdition viewOnly />);
    expect(playing).toContain('Top 10');
    expect(playing).not.toContain('Submit score');
    const completed = renderToStaticMarkup(<DailyNineLeaderboard puzzle={edition} officialEdition />);
    expect(completed).toContain('Loading leaderboard');
    expect(playing + completed).not.toContain('Daily #');
    expect(playing + completed).not.toContain('Daily Nine leaderboard');
    expect(completed).not.toContain('Submit score');
  });
  it('keeps a native collapsed active disclosure with a decorative chevron and read-only content', () => {
    for (const officialEdition of [false, true]) {
      const html = renderToStaticMarkup(<ActiveDailyNineLeaderboard puzzle={puzzle} officialEdition={officialEdition} />);
      expect(html).toContain('<details class="game-disclosure active-leaderboard-disclosure">');
      expect(html).toContain('<summary><span>Leaderboard</span>');
      expect(html).toContain('class="active-leaderboard-chevron" aria-hidden="true"');
      expect(html).not.toContain('Submit score');
      expect(html).toContain('Top 10');
    }
  });
  it('distinguishes the automatic fallback from a saved literal Anonymous name', () => {
    const own = { displayName: 'Anonymous', points: 4, rank: 1 };
    const base = { totalEntries: 1, leaders: [own], automaticEntries: true };
    expect(() => decodeDailyNineLeaderboard({ ...base, ownEntry: own })).toThrow();
    for (const hasStoredName of [false, true]) {
      const decoded = decodeDailyNineLeaderboard({ ...base, ownEntry: { ...own, hasStoredName } });
      expect(decoded.ownEntry?.hasStoredName).toBe(hasStoredName);
      expect(savedLeaderboardNameMatches(decoded, 'Anonymous')).toBe(hasStoredName);
      expect(savedLeaderboardNameMatches(decoded, 'Other')).toBe(false);
    }
  });
  it('decodes ties while rejecting invalid leaderboard results', () => {
    expect(() => decodeDailyNineLeaderboard({ totalEntries:2, leaders:[
      { displayName:'Alice', points:4, rank:1 }, { displayName:'Bob', points:4, rank:1 },
    ], ownEntry:null })).not.toThrow();
    expect(() => decodeDailyNineLeaderboard({ totalEntries:1, leaders:[{displayName:'Eve',points:999,rank:1}], ownEntry:null })).toThrow();
    expect(() => decodeDailyNineLeaderboard({ totalEntries:0, leaders:[{displayName:'A',points:1,rank:1}], ownEntry:null })).toThrow();
    expect(() => decodeDailyNineLeaderboard({ totalEntries:0, leaders:[], ownEntry:null })).not.toThrow();
  });
});
