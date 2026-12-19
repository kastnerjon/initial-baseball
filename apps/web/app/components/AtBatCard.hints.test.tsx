import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderCard } from './AtBatCard.test-fixtures';

(globalThis as Record<string, unknown>).React = React;

describe('Permanent hint slots', () => {
  const values = [
    { hintType: 'main_decade', hintLabel: 'Main decade played in', hintValue: '1990s' },
    { hintType: 'teams', hintLabel: 'Teams', hintValue: 'SEA, TEX, NYY' },
    { hintType: 'position', hintLabel: 'Position', hintValue: 'SS' },
    { hintType: 'stats', hintLabel: 'Stats', hintValue: 'HR 696 / RBI 2086 / BA .295' },
  ] as const;
  it.each([0, 1, 2, 3, 4] as const)('preserves four slots at reveal depth %s without masking real text', revealCount => {
    const html = renderCard({ requestPending: false, giveUpPending: false, rulesetVersion: 'points-v4',
      revealCount, revealedHints: values.slice(0, revealCount) });
    expect((html.match(/class="hint-slot hint-slot-/g) ?? []).length).toBe(4);
    expect((html.match(/ masked-hint"/g) ?? []).length).toBe(4 - revealCount);
    expect((html.match(/ revealed-hint"/g) ?? []).length).toBe(revealCount);
    expect(html.includes('1990s')).toBe(revealCount >= 1);
    expect(html.includes('SEA, TEX, NYY')).toBe(revealCount >= 2);
    expect(html.includes('>SS</p>')).toBe(revealCount >= 3);
    expect(html.includes('<dd>696</dd>')).toBe(revealCount >= 4);
    expect(html.includes('hint-stat-placeholders')).toBe(revealCount < 4);
  });
});

describe('Earned stats hint tiles', () => {
  const stats = 'W 200 / L 117 / SV 0 / ERA 3.66 / WHIP 1.28 / K 2488';
  it('keeps every frozen stat in order, including zero and decimals', () => {
    const html = renderCard({ requestPending: false, giveUpPending: false, rulesetVersion: 'points-v4',
      revealCount: 4, revealedHints: [{ hintType: 'stats', hintLabel: 'Stats', hintValue: stats }] });
    expect(html).toContain('class="hint-stat-grid"');
    expect([...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map(match => [match[1], match[2]]))
      .toEqual([['W','200'],['L','117'],['SV','0'],['ERA','3.66'],['WHIP','1.28'],['K','2488']]);
  });
  it('preserves hitter stats and unrecognized historical or unavailable values', () => {
    for (const value of ['AB 10234 / HR 300 / BA .299', 'Stats unavailable', 'W 200 / historical text']) {
      const html = renderCard({ requestPending: false, giveUpPending: false, rulesetVersion: 'points-v4',
        revealCount: 4, revealedHints: [{ hintType: 'stats', hintLabel: 'Stats', hintValue: value }] });
      if (value.startsWith('AB')) {
        expect(html).toContain('<dt>AB</dt><dd>10234</dd>');
        expect(html).toContain('<dt>BA</dt><dd>.299</dd>');
      } else {
        expect(html).toContain(value);
        expect(html).not.toContain('hint-stat-grid');
      }
    }
  });
  it('never adds unrevealed stats or changes legacy hint text', () => {
    const hidden = renderCard({ requestPending: false, giveUpPending: false, rulesetVersion: 'points-v4' });
    expect(hidden).toContain('hint-stat-placeholders');
    expect(hidden).not.toContain('<dt>');
    expect(hidden).not.toContain('2488');
    const legacy = renderCard({ requestPending: false, giveUpPending: false, rulesetVersion: 'points-v3',
      revealCount: 4, revealedHints: [{ hintType: 'stats', hintLabel: 'Stats', hintValue: stats }] });
    expect(legacy).toContain(stats);
    expect(legacy).not.toContain('hint-stat-grid');
  });
});
