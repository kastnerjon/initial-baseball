import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ResultCard, ResultsList } from './ResultsView';
import type { BrowserCompletedGame } from '../browserCompletedGameHistory';

const game: BrowserCompletedGame = {
  key: 'opaque-key', puzzleId: 'opaque-puzzle', puzzleDate: '2026-10-01', puzzleNumber: 1,
  mode: 'Daily', rulesetVersion: 'points-v4', submissionStatus: 'submitted',
  score: 3.5, maximum: 36, totalAtBats: 9,
  atBats: [{ pitchNumber: 1, initials: 'AB', outcome: '3B', hintsRevealed: 1, wrongGuesses: 0, resolution: 'correct', score: 3 }],
};

describe('My Results presentation', () => {
  it('renders score and accessible earned at-bat details without attempt credentials or navigation by date', () => {
    const html = renderToStaticMarkup(<ResultsList history={{ status: 'ready', games: [game], unreadableRecords: 0 }} />);
    expect(html).toContain('<details');
    expect(html).toContain('<summary class="games-completed-row">');
    expect(html).toContain('class="games-score"');
    expect(html).toContain('3.5 pts');
    expect(html).toContain('Filter games');
    expect(html).not.toContain('Highest percentile');
    expect(html).toContain('3.5 / 36');
    expect(html).toContain('<caption>Daily Nine #1');
    expect(html).toContain('scope="col">Initials');
    expect(html).toContain('AB</td>');
    expect(html).toContain('3B</td>');
    expect(html).not.toContain('opaque-key');
    expect(html).not.toContain('opaque-puzzle');
    expect(html).not.toContain('href=');
  });
  it('reopens only exact original-primary links under the gate and marker', () => {
    const puzzleId = 'daily-2026-10-01-editorial-12345678';
    const marked = { ...game, puzzleId, originalPrimaryReplay: true as const };
    const history = { status: 'ready' as const, games: [marked], unreadableRecords: 0 };
    expect(renderToStaticMarkup(<ResultsList history={history} />)).not.toContain('Open scorecard');
    expect(renderToStaticMarkup(<ResultsList history={history} originalPrimaryReplayEnabled />)).toContain('href="/archive/original/2026-10-01/' + puzzleId + '"');
    expect(renderToStaticMarkup(<ResultsList history={{ ...history, games: [{ ...marked, puzzleId: 'unverified' }] }} originalPrimaryReplayEnabled />)).not.toContain('Open scorecard');
    expect(renderToStaticMarkup(<ResultsList history={{ ...history, games: [{ ...game, puzzleId }] }} originalPrimaryReplayEnabled />)).not.toContain('Open scorecard');
  });
  it('shows Classic runs rather than an invented point maximum', () => {
    const html = renderToStaticMarkup(<ResultsList history={{ status: 'ready', games: [{ ...game, mode: 'Classic', maximum: null, score: 2 }], unreadableRecords: 0 }} />);
    expect(html).toContain('2 runs');
    expect(html).toContain('scope="col">Runs');
    expect(html).not.toContain('/ 36');
  });
  it('keeps empty, unreadable and unavailable history honest', () => {
    expect(renderToStaticMarkup(<ResultsList history={null} />)).toContain('Loading');
    expect(renderToStaticMarkup(<ResultsList history={{ status: 'unavailable' }} />)).toContain('aren’t available');
    const html = renderToStaticMarkup(<ResultsList history={{ status: 'ready', games: [], unreadableRecords: 1 }} />);
    expect(html).toContain('couldn’t be read');
    expect(html).toContain('No completed games');
    expect(html).not.toContain('0 /');
  });
  it('filters archive deep links by exact puzzle identity, never date or Daily mode', () => {
    const target = { ...game, key: 'archive-target', puzzleId: 'archive-beta-v1-daily-7',
      puzzleNumber: 7, mode: 'Archive' as const, score: 22 };
    const another = { ...target, key: 'archive-other', puzzleId: 'archive-beta-v1-daily-8',
      score: 19 };
    const html = renderToStaticMarkup(<ResultsList
      archivePuzzleId="archive-beta-v1-daily-7"
      history={{ status: 'ready', unreadableRecords: 0,
        games: [game, another, target] }} />);
    expect(html).not.toContain('Filter games');
    expect(html).toContain('22 / 36');
    expect(html).toContain('Back to My Games');
    expect(html).not.toContain('19 / 36');
    expect(html).not.toContain('3.5 / 36');
    expect(html).not.toContain('archive-target');
    expect(html).not.toContain('archive-other');
  });
  it('does not invent a zero or leak another result for an unmatched archive filter', () => {
    const html = renderToStaticMarkup(<ResultsList archivePuzzleId="archive-beta-v1-daily-9"
      history={{ status: 'ready', unreadableRecords: 0, games: [game] }} />);
    expect(html).toContain('No completed result is saved here');
    expect(html).not.toContain('3.5 / 36');
    expect(html).not.toContain('0 /');
  });
});

it('names the edition and reopens its exact dated scorecard', () => {
  const puzzleId = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
  const html = renderToStaticMarkup(<ResultsList history={{ status: 'ready', unreadableRecords: 0,
    games: [{ ...game, puzzleId, editionTitle: 'Night game' }] }} />);
  expect(html).toContain('Night game');
  expect(html).not.toContain('Daily #');
  expect(html).toContain('href="/daily/editions/' + puzzleId + '?date=2026-10-01"');
});

it('renders an ordinal percentile next to the score without leaking the exclusion identity', () => {
  const html = renderToStaticMarkup(<ResultCard game={{ ...game, comparisonResultId: 'private-anonymous-id' }} percentile="75th" />);
  expect(html).toContain('3.5 / 36');
  expect(html).toContain('75th');
  expect(html).toContain('75th percentile');
  expect(html).toContain('Oct 1, 2026');
  expect(html).not.toContain('private-anonymous-id');
  expect(renderToStaticMarkup(<ResultCard game={game} percentile={null} />)).toContain('Percentile unavailable');
});

it('bounds the first rendered page and exposes pagination', () => {
  const history = { status: 'ready' as const, unreadableRecords: 0, games: Array.from({ length: 25 }, (_, i) =>
    ({ ...game, key: 'row-' + i, puzzleNumber: i + 1 })) };
  const html = renderToStaticMarkup(<ResultsList history={history} />);
  expect((html.match(/<summary class="games-completed-row">/g) ?? []).length).toBe(15);
  expect(html).toContain('25 completed games');
  expect(html).toContain('1–15 of 25');
});

it('deep links the exact retained Daily scorecard even when gameplay is reset', () => {
  const puzzleId = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
  const selected = { puzzleId, puzzleDate: game.puzzleDate, puzzleNumber: game.puzzleNumber! };
  const target = { ...game, ...selected, key: 'target', score: 22 };
  const unavailable = renderToStaticMarkup(<ResultsList history={{status:'unavailable'}} dailySelection={selected} />);
  expect(unavailable).toContain('Back to My Games');
  expect(unavailable).not.toContain('Open scorecard');
  const history = { status: 'ready' as const, unreadableRecords: 0, games: [target,
    { ...target, key: 'sibling', puzzleId: 'sibling', score: 19 },
    { ...target, key: 'wrong-date', puzzleDate: '2026-10-02', score: 15 },
    { ...target, key: 'wrong-number', puzzleNumber: 2, score: 10 },
    { ...target, key: 'archive', mode: 'Archive' as const, score: 8 }] };
  const html = renderToStaticMarkup(<ResultsList history={history} dailySelection={selected} />);
  expect(html).toContain('22 / 36');
  expect(html).not.toContain('Filter games');
  expect(html).toContain('<details class="my-result" open="">');
  expect(html).toContain('Back to My Games');
  for (const score of [19, 15, 10, 8]) expect(html).not.toContain(score + ' / 36');
  expect(renderToStaticMarkup(<ResultsList history={history} dailySelection={{ ...selected, puzzleId: 'missing' }} />))
    .toContain('No completed result is saved here for this Daily lineup.');
});

it('renders a Custom guest result with its actual maximum and exact lineup link',()=>{
  const puzzleId='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174099';
  const html=renderToStaticMarkup(<ResultCard game={{...game,mode:'Custom',puzzleId,customTitle:'Mets',
    puzzleNumber:null,maximum:4,score:4,totalAtBats:1}} creator="Yoni" />);
  expect(html).toContain('Mets');
  expect(html).toContain(' · by Yoni');
  expect(html).toContain('4 / 4');
  expect(html).toContain('/custom/'+puzzleId);
  expect(html).not.toContain('Custom #null');
});
