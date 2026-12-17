import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UnifiedOfficialDailyArchiveSection } from './UnifiedOfficialDailyArchiveSection';
import type { UnifiedArchivePage } from '../unifiedOfficialDailyArchiveMerge';

const records: UnifiedArchivePage['dates'] = [
  { puzzleDate: '2026-11-05', editions: [
    { kind: 'legacy-primary', puzzleDate: '2026-11-05', puzzleNumber: 193,
      editionNumber: 1, title: 'Puzzle 1', puzzleId: null },
    { kind: 'official-secondary', puzzleDate: '2026-11-05', puzzleNumber: 193,
      editionNumber: 2, title: 'Modern', puzzleId: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08' },
    { kind: 'official-secondary', puzzleDate: '2026-11-05', puzzleNumber: 193,
      editionNumber: 3, title: '70s/80s/90s', puzzleId: 'daily-ed-v1-6077ee21-9370-4cf3-aa21-74c50b485591' },
  ] },
  { puzzleDate: '2026-11-04', editions: [
    { kind: 'legacy-primary', puzzleDate: '2026-11-04', puzzleNumber: 192,
      editionNumber: 1, title: 'Puzzle 1', puzzleId: null },
    { kind: 'official-secondary', puzzleDate: '2026-11-04', puzzleNumber: 192,
      editionNumber: 2, title: 'Puzzle 2', puzzleId: 'daily-ed-v1-269b64cf-1242-4775-a2e3-04b999ae088e' },
  ] },
];

describe('one date-grouped historical official Archive presentation', () => {
  it('keeps secondary metadata unlinked when practice is disabled', () => {
    const html = renderToStaticMarkup(<UnifiedOfficialDailyArchiveSection
      practiceAvailable={false} competitiveAvailable={false} page={{ dates: records, nextCursor: null }} />);
    expect(html).not.toContain('href="/daily/editions/');
    expect(html).not.toContain('Practice · no competitive score');
    expect(html).toContain('No playable lineups on this page.');
    expect(html).not.toContain('<details class="game-disclosure" open');
  });


  it('lists the actual primary and all same-day secondary occurrences in order', () => {
    const html = renderToStaticMarkup(<UnifiedOfficialDailyArchiveSection practiceAvailable competitiveAvailable={false} page={{
      dates: records, nextCursor: { puzzleDate: '2026-11-04', editionNumber: 2 },
    }} />);
    expect(html).toContain('Official lineups');
    expect(html).not.toContain('Daily #193');
    expect(html).toContain('Modern');
    expect(html).toContain('70s/80s/90s');
    expect(html).not.toContain('Daily #192');
    expect(html).toContain('Puzzle 2');
    expect((html.match(/class="scorebook-row scorebook-archive-grid"/g) ?? []).length).toBe(3);
    expect(html).toContain('scorebook-header scorebook-archive-grid');
    expect(html.indexOf('Modern')).toBeLessThan(html.indexOf('Some earlier lineups'));
    expect(html).toContain('Nov 5, 2026');
    expect((html.match(/Practice · no competitive score/g) ?? []).length).toBe(3);
    expect(html.split('href="/daily/editions/').length - 1).toBe(3);
    expect(html).toContain('/archive?afterDate=2026-11-04&amp;afterEdition=2');
  });

  it('labels scored entries accurately without exposing legacy primary replay', () => {
    const html = renderToStaticMarkup(<UnifiedOfficialDailyArchiveSection
      practiceAvailable competitiveAvailable page={{ dates: records, nextCursor: null }} />);
    expect((html.match(/Scored play/g) ?? []).length).toBe(3);
    expect(html).not.toContain('Practice · no competitive score');
    expect(html.split('href="/daily/editions/').length - 1).toBe(3);
  });

  it('links only published exact-ID secondary puzzles, never synthetic legacy primary IDs', () => {
    const html = renderToStaticMarkup(<UnifiedOfficialDailyArchiveSection practiceAvailable competitiveAvailable={false} page={{
      dates: records, nextCursor: null,
    }} />);
    expect(html).not.toContain('daily-2026-11-05-v1');
    expect(html).not.toContain('href="/daily/2026-11-05"');
    expect(html).not.toContain('daily/editions/null');
    expect(html).not.toContain('/daily/editions/daily-2026');
    expect((html.match(/href="\/daily\/editions\//g) ?? []).length).toBe(3);
    expect(html).toContain('href="/daily/editions/daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08?date=2026-11-05"');
    expect(html).toContain('href="/daily/editions/daily-ed-v1-6077ee21-9370-4cf3-aa21-74c50b485591?date=2026-11-05"');
    expect(html).toContain('href="/daily/editions/daily-ed-v1-269b64cf-1242-4775-a2e3-04b999ae088e?date=2026-11-04"');
    expect(html).not.toContain('/daily/editions/null');
  });

  it('links a verified original cohort separately from beta and secondary editions', () => {
    const id = 'daily-2026-11-05-editorial-12345678';
    const html = renderToStaticMarkup(<UnifiedOfficialDailyArchiveSection practiceAvailable competitiveAvailable page={{
      dates: [{ puzzleDate: '2026-11-05', editions: [
        { kind: 'sealed-primary', puzzleDate: '2026-11-05', puzzleNumber: 193,
          editionNumber: 1, title: 'Puzzle 1', puzzleId: id }, records[0]!.editions[1]!,
      ] }, records[1]!], nextCursor: null,
    }} />);
    expect(html).toContain('/archive/original/2026-11-05/' + id);
    expect(html).toContain('Daily Nine (All Eras)');
    expect(html).toContain('Some earlier lineups');
    expect(html).not.toContain('archive-beta-v1');
  });

  it('supports a partial date page, an empty page, and the end-of-list cursor', () => {
    const partial = renderToStaticMarkup(<UnifiedOfficialDailyArchiveSection practiceAvailable competitiveAvailable={false} page={{
      dates: [{ puzzleDate: records[0]!.puzzleDate,
        editions: records[0]!.editions.slice(1, 2) }],
      nextCursor: { puzzleDate: '2026-11-05', editionNumber: 2 },
    }} />);
    expect(partial).toContain('Modern');
    expect(partial).not.toContain('Historical replay unavailable');
    expect(partial).toContain('/archive?afterDate=2026-11-05&amp;afterEdition=2');
    const empty = renderToStaticMarkup(<UnifiedOfficialDailyArchiveSection practiceAvailable competitiveAvailable={false} page={{
      dates: [], nextCursor: null,
    }} />);
    expect(empty).toContain('No playable lineups on this page.');
    expect(empty).not.toContain('Older lineups');
  });

  it('escapes editor-provided titles and does not emit hidden answers or scored comparisons', () => {
    const html = renderToStaticMarkup(<UnifiedOfficialDailyArchiveSection practiceAvailable competitiveAvailable={false} page={{
      dates: [{ puzzleDate: '2026-11-05', editions: [{
        kind: 'official-secondary', puzzleDate: '2026-11-05', puzzleNumber: 193,
        editionNumber: 2, title: '<img src=x onerror=alert(1)>',
        puzzleId: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08',
      }] }],
      nextCursor: null,
    }} />);
    expect(html).not.toContain('<img ');
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('clue_snapshot');
    expect(html).not.toContain('canonicalPlayerIds');
    expect(html).toContain('href="/daily/editions/daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08?date=2026-11-05"');
    expect(html).not.toContain('Leaderboard');
    expect(html).not.toContain('AVG');
  });
});

it('lists the current primary, current exact named edition and older original in a single ordered scorebook', () => {
  const today = '2026-11-06';
  const id = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
  const html = renderToStaticMarkup(<UnifiedOfficialDailyArchiveSection today={today}
    current={{ puzzleDate: today, editions: [{ puzzleDate: today, puzzleNumber: 194,
      editionNumber: 2, editionKey: 'current', puzzleId: id, title: 'Current special' }], nextCursor: 2 }}
    practiceAvailable competitiveAvailable page={{ dates: [{ puzzleDate: '2026-11-05', editions: [{
      kind: 'sealed-primary', puzzleDate: '2026-11-05', puzzleNumber: 193, editionNumber: 1,
      title: 'Puzzle 1', puzzleId: 'daily-2026-11-05-editorial-12345678',
    }] }], nextCursor: null }} />);
  expect((html.match(/class="scorebook-list"/g) ?? []).length).toBe(1);
  expect(html.indexOf('Current special')).toBeLessThan(html.indexOf('Nov 5, 2026'));
  expect(html).toContain('href="/daily/editions/' + id + '?date=' + today + '"');
  expect(html).toContain('/daily/editions?afterEdition=2&amp;cursorDate=' + today);
  expect(html).not.toContain('Archive beta');
});

it('omits practice-only editions in ranked Discover without changing the legacy view', () => {
  const html = renderToStaticMarkup(<UnifiedOfficialDailyArchiveSection practiceAvailable competitiveAvailable={false}
    discoverFilter={{ order: 'newest' }} page={{ dates: records, nextCursor: null }} />);
  expect(html).not.toContain('Modern');
  expect(html).not.toContain('Practice');
  expect(html).not.toContain('/daily/editions/');
});
