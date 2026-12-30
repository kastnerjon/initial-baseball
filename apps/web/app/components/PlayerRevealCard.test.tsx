import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CanonicalRevealViewModel } from '../canonicalRevealViewModel';
import { DEFAULT_REVEAL_COLUMNS } from '../revealPresentationConfig';
import { PlayerRevealCard } from './PlayerRevealCard';

(globalThis as Record<string, unknown>).React = React;

const batting = Object.fromEntries(DEFAULT_REVEAL_COLUMNS.hitter.map((column) => [column, column]));
const pitching = Object.fromEntries(DEFAULT_REVEAL_COLUMNS.pitcher.map((column) => [column, column]));
const reveal: CanonicalRevealViewModel = {
  playerId: 'ibp_test',
  displayName: 'Two Way Player',
  playerType: 'two-way',
  primaryPosition: 'P',
  yearsPlayedDisplay: '2024–2025',
  teamIds: ['NYA'],
  career: { lines: [{ kind: 'hitter', stats: batting }, { kind: 'pitcher', stats: pitching }] },
  seasons: [{
    season: 2025,
    teamIds: ['NYA'],
    lines: [{ kind: 'hitter', stats: batting }, { kind: 'pitcher', stats: pitching }],
  }],
};

describe('PlayerRevealCard stat columns', () => {
  it('omits only the redundant P in current pitcher metadata', () => {
    const pitcher: CanonicalRevealViewModel = {
      ...reveal, playerType: 'pitcher', career: { lines: [{ kind: 'pitcher', stats: pitching }] },
      seasons: [],
    };
    expect(renderToStaticMarkup(<PlayerRevealCard reveal={pitcher} refined />))
      .toContain('2024–2025 · Pitcher</p>');
    expect(renderToStaticMarkup(<PlayerRevealCard reveal={pitcher} />))
      .toContain('2024–2025 · Pitcher · P</p>');
    expect(renderToStaticMarkup(<PlayerRevealCard reveal={reveal} refined />))
      .toContain('2024–2025 · Two-way · P</p>');
  });

  it('renders matching career and season hitter order while leaving two-way pitching tables intact', () => {
    const html = renderToStaticMarkup(<PlayerRevealCard reveal={reveal} />);
    const headings = [...html.matchAll(/<thead>(.*?)<\/thead>/g)].map((match) =>
      [...(match[1] ?? '').matchAll(/<abbr title="[^"]+">([^<]+)<\/abbr>/g)].map((column) => column[1]));

    expect(headings).toEqual([
      ['AB', 'R', 'H', 'HR', 'RBI', 'SB', 'BA', 'OBP', 'SLG', 'OPS'],
      ['W', 'L', 'SV', 'ERA', 'WHIP', 'K', 'IP'],
      ['AB', 'R', 'H', 'HR', 'RBI', 'SB', 'BA', 'OBP', 'SLG', 'OPS'],
      ['W', 'L', 'SV', 'ERA', 'WHIP', 'K', 'IP'],
    ]);
    expect(html.match(/role="region" aria-label="(?:Career|Season-by-season) batting/g)).toHaveLength(2);
    expect(html.match(/role="region" aria-label="(?:Career|Season-by-season) pitching/g)).toHaveLength(2);
  });
});


describe('PlayerRevealCard season table mobile presentation contract', () => {
  it('marks Team separately so narrow CSS can let it scroll while Season remains the row header', () => {
    const html = renderToStaticMarkup(<PlayerRevealCard reveal={reveal} />);
    const seasonTables = [...html.matchAll(/<div class="player-reveal-stat-strip"[^>]*aria-label="Season-by-season[^>]*>(.*?)<\/table>/g)]
      .map((match) => match[1] ?? '');

    expect(seasonTables).toHaveLength(2);
    for (const table of seasonTables) {
      expect(table).toContain('<th scope="col" class="stat-team">Team</th>');
      expect(table).toContain('<th scope="row">2025</th>');
      expect(table).toContain('<td class="stat-team">NYA</td>');
    }
  });
});

describe('PlayerRevealCard full team history', () => {
  it('displays long ordered careers with repeated club appearances', () => {
    const clubs = ['OAK','NYY','OAK','TOR','OAK','SDP','ANA','SDP','OAK','NYN','SEA','SDP','BOS','LAD'];
    const html = renderToStaticMarkup(<PlayerRevealCard reveal={{ ...reveal, teamIds: clubs }} />);
    expect(html).toContain(clubs.join(', '));
    expect(html).toContain('class="player-reveal-teams"');
  });
});

describe('PlayerRevealCard sourced single-season highs', () => {
  const peaks = {
    homeRuns: { season: 2001, value: 73 },
    strikeouts: { season: 1997, value: 292 },
  };
  function render(role: CanonicalRevealViewModel['playerType'], values: CanonicalRevealViewModel['career']['regularSeasonPeaks']) {
    return renderToStaticMarkup(<PlayerRevealCard reveal={{
      ...reveal, playerType: role, career: { ...reveal.career, regularSeasonPeaks: values },
    }} />);
  }

  it('shows only the relevant sourced category for hitters and pitchers', () => {
    const hitter = render('hitter', peaks);
    expect(hitter).toContain('Single-season highs');
    expect(hitter).toContain('<dt>Home runs</dt><dd><strong>73</strong> <span>(2001)</span></dd>');
    expect(hitter).not.toContain('<dt>Strikeouts</dt>');

    const pitcher = render('pitcher', peaks);
    expect(pitcher).toContain('<dt>Strikeouts</dt><dd><strong>292</strong> <span>(1997)</span></dd>');
    expect(pitcher).not.toContain('<dt>Home runs</dt>');
  });

  it('shows both categories for two-way players, retaining existing career tables', () => {
    const html = render('two-way', peaks);
    expect(html).toContain('aria-label="Single-season highs"');
    expect(html).toContain('<dt>Home runs</dt>');
    expect(html).toContain('<dt>Strikeouts</dt>');
    expect(html).toContain('aria-label="Career batting summary"');
    expect(html).toContain('aria-label="Career pitching summary"');
  });

  it('omits unsupported highs and tolerates old saved reveals', () => {
    expect(render('hitter', undefined)).not.toContain('Single-season highs');
    const zero = render('hitter', { homeRuns: { season: 1912, value: 0 }, strikeouts: null });
    expect(zero).toContain('<strong>0</strong> <span>(1912)</span>');
    expect(render('two-way', { homeRuns: null, strikeouts: null })).not.toContain('Single-season highs');
  });
});

describe('Refined Daily career tiles', () => {
  it('orders both eight-stat summaries and keeps additional career stats in the disclosure', () => {
    const html = renderToStaticMarkup(<PlayerRevealCard reveal={reveal} refined />);
    const grids = [...html.matchAll(/<dl class="refined-career-grid">(.*?)<\/dl>/g)];
    expect(grids.map(grid => [...grid[1]!.matchAll(/<abbr title="[^"]+">([^<]+)<\/abbr>/g)].map(m => m[1])))
      .toEqual([['AVG','HR','RBI','SB','H','R','OBP','OPS'], ['W','L','SV','K','ERA','WHIP','IP','K/9']]);
    expect(html).not.toContain('Career batting ·');
    const totals = [...html.matchAll(/<tr class="reveal-career-total">(.*?)<\/tr>/g)];
    expect(totals).toHaveLength(2);
    expect(totals[0]?.[1]).toContain('<td>AB</td>');
    expect(totals[0]?.[1]).toContain('<td>SLG</td>');
    expect(html).toContain('>XBH</abbr>');
    expect(html).toContain('>K/BB</abbr>');
    expect(html).toContain('<dt><abbr title="Innings pitched">IP</abbr></dt><dd>IP</dd>');
    expect(html.match(/<thead>/g)).toHaveLength(2);
    expect(html).toContain('Season-by-season pitching statistics');
    expect(html).toContain('Season-by-season batting statistics');
  });

  it.each([
    [2212, '3948.0', '5.04'], [10, '6.2', '13.50'], [1, '0.1', '27.00'],
    [0, '1.0', '0.00'], [5, '0.0', '—'], [1, '2.3', '—'], ['—', '9.0', '—'], [5, '—', '—'],
  ] as const)('renders K/9 for %s strikeouts in %s innings', (K, IP, expected) => {
    const html = renderToStaticMarkup(<PlayerRevealCard refined reveal={{ ...reveal, playerType: 'pitcher',
      seasons: [], career: { lines: [{kind:'pitcher', stats:{K, IP}}] } }} />);
    expect(html).toContain('K/9</abbr></dt><dd>' + expected + '</dd>');
  });

  it('keeps zero distinct from unavailable and all ordered team history in the refined view', () => {
    const html = renderToStaticMarkup(<PlayerRevealCard refined reveal={{ ...reveal, playerType: 'pitcher',
      teamIds: ['OAK', 'NYY', 'OAK'], career: { lines: [{ kind: 'pitcher', stats: { SV: 0, IP: '1080.1' } }] } }} />);
    expect(html).toContain('<dt><abbr title="Saves">SV</abbr></dt><dd>0</dd>');
    expect(html).toContain('<dt><abbr title="Innings pitched">IP</abbr></dt><dd>1,080.1</dd>');
    expect(html).toContain('<dt><abbr title="Wins">W</abbr></dt><dd>—</dd>');
    expect(html).toContain('OAK, NYY, OAK');
  });
});
