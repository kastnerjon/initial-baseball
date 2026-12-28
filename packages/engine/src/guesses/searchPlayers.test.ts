import { expect, it } from 'vitest';
import type { Player } from '@initial-baseball/shared';
import { normalizeGuess } from './normalizeGuess.js';
import { prepareCanonicalPlayerSearch, searchCanonicalPlayers, searchPlayers } from './searchPlayers.js';

it.each(['jd davis', 'J.D. Davis', 'J. D. Davis', 'j d davis', 'Jonathan Gregory Davis'])(
  'finds the compact canonical name from %s without changing its answer ID', query => {
    const result = searchCanonicalPlayers(query, [{
      id: 'ibp_4473834d18a00a119b8d',
      displayName: 'JD Davis',
      aliases: ['J. D. Davis', 'Jonathan Gregory Davis'],
    }]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      playerId: 'ibp_4473834d18a00a119b8d',
      acceptedPlayerIds: ['ibp_4473834d18a00a119b8d'],
      displayName: 'JD Davis',
    });
  },
);

it('keeps initials-only clue queries blocked with compact given names', () => {
  expect(searchCanonicalPlayers('j d', [{
    id: 'davis', displayName: 'JD Davis', aliases: ['J. D. Davis'],
  }])).toEqual([]);
});

const players: Player[] = [
  {
    id: 'david-wright',
    fullName: 'David Wright',
    displayName: 'David Wright',
    primaryRole: 'hitter',
    primaryPosition: '3B',
    mainDecade: '2000s',
    firstYear: null,
    lastYear: null,
    yearsPlayedDisplay: 'Unknown',
    primaryTeam: 'NYM',
    teamsDisplay: 'NYM',
    statsLine: 'HR 242 / RBI 970 / BA .296 / OBP .376 / SB 196',
    careerStats: null,
    dailyEligibilityTier: 'core',
    dailyEligible: true,
    aliases: ['Captain America'],
  },
  {
    id: 'david-ortiz-duplicate-non-eligible',
    fullName: 'David Ortiz',
    displayName: 'David Ortiz',
    primaryRole: 'hitter',
    primaryPosition: 'DH',
    mainDecade: '2000s',
    firstYear: null,
    lastYear: null,
    yearsPlayedDisplay: 'Unknown',
    primaryTeam: 'BOS',
    teamsDisplay: 'MIN, BOS',
    statsLine: 'HR 541 / RBI 1768 / BA .286 / OBP .380 / SB 17',
    careerStats: null,
    dailyEligibilityTier: 'none',
    dailyEligible: false,
    aliases: ['Big Papi'],
  },
  {
    id: 'david-ortiz',
    fullName: 'David Ortiz',
    displayName: 'David Ortiz',
    primaryRole: 'hitter',
    primaryPosition: 'DH',
    mainDecade: '2000s',
    firstYear: null,
    lastYear: null,
    yearsPlayedDisplay: 'Unknown',
    primaryTeam: 'BOS',
    teamsDisplay: 'MIN, BOS',
    statsLine: 'HR 541 / RBI 1768 / BA .286 / OBP .380 / SB 17',
    careerStats: null,
    dailyEligibilityTier: 'core',
    dailyEligible: true,
    aliases: ['Big Papi'],
  },
  {
    id: 'david-ortiz-duplicate-core',
    fullName: 'David Ortiz',
    displayName: 'David Ortiz',
    primaryRole: 'hitter',
    primaryPosition: 'DH',
    mainDecade: '2000s',
    firstYear: null,
    lastYear: null,
    yearsPlayedDisplay: 'Unknown',
    primaryTeam: 'BOS',
    teamsDisplay: 'MIN, BOS',
    statsLine: 'HR 541 / RBI 1768 / BA .286 / OBP .380 / SB 17',
    careerStats: null,
    dailyEligibilityTier: 'core',
    dailyEligible: true,
    aliases: ['Big Papi'],
  },
  {
    id: 'david-cone',
    fullName: 'David Cone',
    displayName: 'David Cone',
    primaryRole: 'pitcher',
    primaryPosition: 'SP',
    mainDecade: '1990s',
    firstYear: null,
    lastYear: null,
    yearsPlayedDisplay: 'Unknown',
    primaryTeam: 'TOR',
    teamsDisplay: 'KCR, NYM, TOR, NYY, BOS',
    statsLine: 'W 194 / L 126 / ERA 3.46 / WHIP 1.17 / K 2668',
    careerStats: null,
    dailyEligibilityTier: 'core',
    dailyEligible: true,
    aliases: [],
  },
  {
    id: 'cc-sabathia',
    fullName: 'C.C. Sabathia',
    displayName: 'CC Sabathia',
    primaryRole: 'pitcher',
    primaryPosition: 'SP',
    mainDecade: '2000s',
    firstYear: null,
    lastYear: null,
    yearsPlayedDisplay: 'Unknown',
    primaryTeam: 'NYY',
    teamsDisplay: 'CLE, MIL, NYY',
    statsLine: 'W 251 / L 161 / ERA 3.74 / WHIP 1.26 / K 3093',
    careerStats: null,
    dailyEligibilityTier: 'core',
    dailyEligible: true,
    aliases: ['Carsten Sabathia'],
  },
  {
    id: 'oneil-cruz',
    fullName: "O'Neil Cruz",
    displayName: "O'Neil Cruz",
    primaryRole: 'hitter',
    primaryPosition: 'SS',
    mainDecade: '2020s',
    firstYear: null,
    lastYear: null,
    yearsPlayedDisplay: 'Unknown',
    primaryTeam: 'PIT',
    teamsDisplay: 'PIT',
    statsLine: 'HR 49 / RBI 131 / BA .251 / OBP .320 / SB 32',
    careerStats: null,
    dailyEligibilityTier: 'none',
    dailyEligible: false,
    aliases: [],
  },
  {
    id: 'chris-davis-hitter',
    fullName: 'Chris Davis',
    displayName: 'Chris Davis',
    primaryRole: 'hitter',
    primaryPosition: '1B',
    mainDecade: '2010s',
    firstYear: null,
    lastYear: null,
    yearsPlayedDisplay: 'Unknown',
    primaryTeam: 'BAL',
    teamsDisplay: 'TEX, BAL',
    statsLine: 'HR 295 / RBI 780 / BA .233 / OBP .315 / SB 7',
    careerStats: null,
    dailyEligibilityTier: 'extended',
    dailyEligible: true,
    aliases: [],
  },
  {
    id: 'chris-davis-pitcher',
    fullName: 'Chris Davis',
    displayName: 'Chris Davis',
    primaryRole: 'pitcher',
    primaryPosition: 'P',
    mainDecade: '1990s',
    firstYear: null,
    lastYear: null,
    yearsPlayedDisplay: 'Unknown',
    primaryTeam: 'SEA',
    teamsDisplay: 'SEA',
    statsLine: 'W 0 / L 0 / ERA 8.31 / WHIP 2.08 / K 4',
    careerStats: null,
    dailyEligibilityTier: 'none',
    dailyEligible: false,
    aliases: [],
  },
  {
    id: 'luis-arraez',
    fullName: 'Luis Reveron Arráez',
    displayName: 'Luis Reveron Arráez',
    primaryRole: 'hitter',
    primaryPosition: '2B',
    mainDecade: '2020s',
    firstYear: null,
    lastYear: null,
    yearsPlayedDisplay: 'Unknown',
    primaryTeam: 'MIN',
    teamsDisplay: 'MIN, MIA, SD',
    statsLine: 'HR 28 / RBI 247 / BA .323 / OBP .372 / SB 15',
    careerStats: null,
    dailyEligibilityTier: 'extended',
    dailyEligible: true,
    aliases: ['Luis Sangel Arráez'],
  },
];

it('returns multiple players for a shared name fragment', () => {
  expect(searchPlayers('david', players).map((player) => player.playerId)).toEqual([
    'david-cone',
    'david-ortiz',
    'david-wright',
  ]);
});

it('ranks a more specific starts-with match highly', () => {
  expect(searchPlayers('david wri', players)[0]?.playerId).toBe('david-wright');
});

it('matches aliases using substring search', () => {
  expect(searchPlayers('papi', players).map((player) => player.playerId)).toEqual(['david-ortiz']);
});

it('dedupes repeated visible player names from search results', () => {
  const results = searchPlayers('david ort', players);

  expect(results.map((player) => player.displayName)).toEqual(['David Ortiz']);
  expect(results[0]?.playerId).toBe('david-ortiz');
  expect(results[0]?.acceptedPlayerIds).toEqual([
    'david-ortiz',
    'david-ortiz-duplicate-core',
    'david-ortiz-duplicate-non-eligible',
  ]);
});

it('does not return duplicate normalized display names', () => {
  const normalizedDisplayNames = searchPlayers('david', players).map((player) => normalizeGuess(player.displayName));

  expect(new Set(normalizedDisplayNames).size).toBe(normalizedDisplayNames.length);
});

it('normalizes punctuation and repeated spaces in queries', () => {
  expect(searchPlayers('  c.c.,   sab  ', players)[0]?.playerId).toBe('cc-sabathia');
  expect(searchPlayers("  o'neil  ", players)[0]?.playerId).toBe('oneil-cruz');
});

it('groups same-name players into one visible result with all accepted ids', () => {
  const results = searchPlayers('chris davis', players);

  expect(results.map((player) => player.displayName)).toEqual(['Chris Davis']);
  expect(results[0]?.playerId).toBe('chris-davis-hitter');
  expect(results[0]?.acceptedPlayerIds).toEqual(['chris-davis-hitter', 'chris-davis-pitcher']);
});

it('matches accented names with unaccented and accented queries', () => {
  for (const query of ['luis arraez', 'arraez', 'luis arráez', 'arráez']) {
    expect(searchPlayers(query, players)[0]?.playerId).toBe('luis-arraez');
  }
});

it('limits and stabilizes results for deterministic ordering', () => {
  const results = searchPlayers('david', players);
  expect(results).toHaveLength(3);
  expect(results[0]?.displayName).toBe('David Cone');
  expect(results[1]?.displayName).toBe('David Ortiz');
  expect(results[2]?.displayName).toBe('David Wright');
});

it.each(['d o', 'D / W', 'c c s', 'l r a'])('rejects initials-only legacy search %s', (query) => {
  expect(searchPlayers(query, players)).toEqual([]);
});

it('reuses only roster data across guess and lineup lookups', () => {
  const roster = [
    { id: 'a', displayName: 'José Smith', aliases: ['Joey'], firstYear: 1980 },
    { id: 'b', displayName: 'Jose Smith', aliases: [], firstYear: 1990 },
    { id: 'c', displayName: 'Joey Jones', fullName: 'Joseph James Jones', aliases: [] },
  ];
  const search = prepareCanonicalPlayerSearch(roster);
  for (const preferExactNames of [true, false, true]) {
    for (const query of ['joey', 'j s', 'jose', 'jose s', 'joseph j', 'zzz', '']) {
      expect(search(query, { preferExactNames })).toEqual(searchCanonicalPlayers(query, roster, { preferExactNames }));
    }
  }
  expect(search('j s')).toEqual([]);
  expect(search('jose')[0]?.requiresYearDisambiguation).toBe(true);
  search('jose')[0]?.acceptedPlayerIds.push('other');
  expect(search('jose')[0]?.acceptedPlayerIds).toHaveLength(1);
  expect(prepareCanonicalPlayerSearch(roster.slice(0, 1))('jose')[0]?.requiresYearDisambiguation).toBe(undefined);
});
