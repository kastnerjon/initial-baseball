import { compatibleCard, cardHeader } from './playerCardTransport';
import { validateOfficialDailyEditionResolutionResponse } from './officialDailyEditionHttpTransport';
import { decodeCustomNineTerminalReveal } from './customNineGameplayPayloadCodec';
import type { CanonicalPlayerReveal } from '@initial-baseball/baseball-data/runtime';
import { describe, expect, it } from 'vitest';
import { statValue } from './careerSummary';
import { createCanonicalRevealViewModel } from './canonicalRevealViewModel';

describe('createCanonicalRevealViewModel', () => {
  it('preserves sourced career season peaks for a resolved player', () => {
    const source = buildTwoWayReveal();
    source.career.regularSeasonPeaks = {
      homeRuns: { season: 2024, value: 54 },
      strikeouts: { season: 2022, value: 219 },
    };
    const model = createCanonicalRevealViewModel(source);
    expect(model.career.regularSeasonPeaks).toEqual(source.career.regularSeasonPeaks);
    expect(model.seasons[0]?.lines[0]?.stats.HR).toBe(44);
  });

  it('preserves both batting and pitching lines for a two-way player', () => {
    const viewModel = createCanonicalRevealViewModel(buildTwoWayReveal());

    expect(viewModel.playerType).toBe('two-way');
    expect(viewModel.career.lines.map((line) => line.kind)).toEqual([
      'hitter',
      'pitcher',
    ]);
    expect(viewModel.career.lines[0]?.stats).toMatchObject({
      HR: 225,
      OPS: '.956',
    });
    expect(viewModel.career.lines[1]?.stats).toMatchObject({
      W: 80,
      ERA: '3.01',
      K: 1050,
    });
    expect(viewModel.seasons[0]?.lines.map((line) => line.kind)).toEqual([
      'hitter',
      'pitcher',
    ]);
    expect(viewModel.seasons[0]?.lines[0]?.stats).toMatchObject({
      HR: 44,
      OPS: '1.066',
    });
    expect(viewModel.seasons[0]?.lines[1]?.stats).toMatchObject({
      W: 10,
      ERA: '3.14',
      K: 167,
    });
  });
});

function buildTwoWayReveal(): CanonicalPlayerReveal {
  return {
    schemaVersion: 1,
    playerId: 'ibp_ab000000000000000000',
    lahmanPlayerId: 'ohtansh01',
    displayName: 'Shohei Ohtani',
    playerType: 'two-way',
    career: {
      firstSeason: 2018,
      lastSeason: 2026,
      seasonCount: 9,
      teamIds: ['LAA', 'LAD'],
      primaryPosition: 'P',
      batting: {
        atBats: 3500,
        runs: 650,
        hits: 980,
        doubles: 190,
        triples: 40,
        homeRuns: 225,
        runsBattedIn: 610,
        stolenBases: 150,
        walks: 450,
        battingAverage: 0.28,
        sluggingPercentage: 0.58,
      },
      pitching: {
        wins: 80,
        losses: 35,
        saves: 0,
        outsPitched: 3000,
        hitsAllowed: 750,
        earnedRuns: 335,
        walksAllowed: 300,
        strikeouts: 1050,
        earnedRunAverage: 3.01,
        whip: 1.05,
      },
      advanced: {
        onBasePercentage: 0.376,
        sluggingPercentage: 0.58,
        ops: 0.956,
        war: null,
        opsPlus: null,
        eraPlus: null,
        fip: null,
      },
      achievements: null,
    },
    seasons: [{
      season: 2023,
      teamIds: ['LAA'],
      positions: { P: 23, DH: 135 },
      batting: {
        atBats: 497,
        runs: 102,
        hits: 151,
        doubles: 26,
        triples: 8,
        homeRuns: 44,
        runsBattedIn: 95,
        stolenBases: 20,
        walks: 91,
        battingAverage: 0.304,
        sluggingPercentage: 0.654,
      },
      pitching: {
        wins: 10,
        losses: 5,
        saves: 0,
        outsPitched: 396,
        hitsAllowed: 85,
        earnedRuns: 46,
        walksAllowed: 55,
        strikeouts: 167,
        earnedRunAverage: 3.14,
        whip: 1.06,
      },
      advanced: {
        onBasePercentage: 0.412,
        sluggingPercentage: 0.654,
        ops: 1.066,
        war: null,
        opsPlus: null,
        eraPlus: null,
        fip: null,
      },
      achievements: null,
    }],
    provenance: {
      canonicalUniversePresent: true,
      careerEnrichmentPresent: true,
      seasonCardCount: 1,
      legalNameExcludedFromDisplayPayload: true,
    },
  };
}

describe('chronological career team identity preservation', () => {
  it('preserves repeated club stints supplied by canonical reveal facts', () => {
    const source = buildTwoWayReveal();
    source.career.teamIdentities = [
      { sourceTeamId: 'TOR', abbreviation: 'TOR', displayName: 'Toronto Blue Jays' },
      { sourceTeamId: 'BOS', abbreviation: 'BOS', displayName: 'Boston Red Sox' },
      { sourceTeamId: 'TOR', abbreviation: 'TOR', displayName: 'Toronto Blue Jays' },
    ];
    const model = createCanonicalRevealViewModel(source);
    expect(model.teamIds).toEqual(['TOR', 'BOS', 'TOR']);
  });
});

describe('baseball card facts', () => {
  it('uses documented games, induction year, and separate two-way totals', () => {
    const source = buildTwoWayReveal();
    source.career.seasonCount = 1;
    source.career.achievements = { hallOfFame: { inducted: true, induction: { year: 2026 } } };
    source.seasons[0]!.positions = { gamesAll: 152, gamesPitcher: 23 };
    const model = createCanonicalRevealViewModel(source);
    expect(model.hallOfFame).toBe('Hall of Fame · 2026');
    expect(model.career.lines.map(line => line.stats.G)).toEqual([152, 23]);
    expect(model.seasons[0]!.lines.map(line => line.stats.G)).toEqual([152, 23]);
    source.career.achievements = { hallOfFame: { inducted: false, ballotAppearances: 5 } };
    source.seasons[0]!.positions = { gamesPitcher: 0 };
    expect(createCanonicalRevealViewModel(source).career.lines.map(line => line.stats.G)).toEqual(['—', 0]);
    expect(createCanonicalRevealViewModel(source).hallOfFame).toBe('');
  });

  it('requires 400 AB and 150 outs, ranking unrounded rates and breaking ties by earliest year', () => {
    const source = buildTwoWayReveal();
    const s = source.seasons[0]!;
    source.seasons = [
      { ...s, season: 2021, batting: { ...s.batting!, atBats: 399, battingAverage: .5 },
        advanced: { ...s.advanced!, ops: 1.5 },
        pitching: { ...s.pitching!, outsPitched: 149, earnedRunAverage: 0, whip: 0 } },
      { ...s, season: 2020, batting: { ...s.batting!, atBats: 400, battingAverage: .305 },
        pitching: { ...s.pitching!, outsPitched: 150, earnedRunAverage: 1.22, whip: .95 } },
      { ...s, season: 2022, pitching: { ...s.pitching!, earnedRunAverage: 1.219 } },
    ];
    expect(createCanonicalRevealViewModel(source).highlights).toEqual(expect.arrayContaining([
      { label: 'AVG', display: '.305', year: 2020 },
      { label: 'OPS', display: '1.066', year: 2020 },
      { label: 'Lowest ERA', display: '1.22', year: 2022 },
      { label: 'Lowest WHIP', display: '0.95', year: 2020 },
    ]));
  });

  it('does not substitute zeros for missing stats or divide by zero', () => {
    const bat = { H: 100, '2B': 19, '3B': 5, HR: 12 };
    expect(statValue(bat, 'TB')).toBe(165);
    expect(statValue(bat, 'XBH')).toBe(36);
    expect(statValue({ H: 100 }, 'XBH')).toBe('—');
    const pitch = { IP: '6.2', K: 10, H: 6, BB: 2 };
    expect(statValue(pitch, 'H/9')).toBe('8.10');
    expect(statValue(pitch, 'BB/9')).toBe('2.70');
    expect(statValue(pitch, 'K/BB')).toBe('5.00');
    expect(statValue({ K: 12, BB: 0 }, 'K/BB')).toBe('—');
  });
});

describe('terminal baseball card compatibility', () => {
  it('round trips real two-way projections through both Custom decoders and the official parser', () => {
    const source = buildTwoWayReveal();
    source.career.achievements = {hallOfFame:{inducted:true,induction:{year:2032}}};
    const model = createCanonicalRevealViewModel(source);
    const current = compatibleCard(model, new Request('https://example.test', { headers:cardHeader }));
    const old = compatibleCard(model, new Request('https://example.test'));
    expect(current).toEqual(model);
    expect(old).not.toHaveProperty('highlights');
    expect(old).not.toHaveProperty('hallOfFame');
    expect(old.career.lines[0]?.stats).not.toHaveProperty('G');
    expect(old.seasons[0]?.lines[1]?.stats).not.toHaveProperty('ER');
    const official = (reveal: unknown) => validateOfficialDailyEditionResolutionResponse({
      progressionToken:'signed-next', hintBundle:null, reveal,
      result:{kind:'strikeout',outcome:'K',strikeCount:3,revealedCount:0,source:'strikeout'},
    });
    for (const card of [current, old]) {
      expect(decodeCustomNineTerminalReveal(decodeCustomNineTerminalReveal(card))).toEqual(card);
      expect(official(card).reveal).toEqual(card);
    }
    for (const extra of [
      {hallOfFame:'sensitive'},
      {highlights:[{label:'HR',year:2023,display:'44',private:'secret'}]},
      {highlights:[{label:'HR',year:2023,display:'secret'}]},
      {career:{lines:[{kind:'hitter',stats:{...model.career.lines[0]!.stats, G:'secret'}}]}},
    ]) {
      expect(() => official({...current,...extra})).toThrow();
      expect(() => decodeCustomNineTerminalReveal({...current,...extra})).toThrow();
    }
  });
});
