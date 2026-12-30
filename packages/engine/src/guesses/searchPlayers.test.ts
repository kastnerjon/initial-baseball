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

it('keeps the ten best unique IDs even when stronger names or aliases arrive last', () => {
  const roster = Array.from({ length: 30 }, (_, index) => ({
    id: String(30 - index), displayName: 'José Smith', aliases: ['The King'],
  }));
  roster.push({ id: 'late', displayName: 'Alan Jones', aliases: ['Jose'] });
  const search = prepareCanonicalPlayerSearch(roster);
  for (const preferExactNames of [false, true]) {
    for (const query of ['j', 'jose', 'jo sm', 'the ki', 'king', 'j s']) {
      expect(search(query, { preferExactNames })).toEqual(searchCanonicalPlayers(query, roster, { preferExactNames }));
    }
  }
  expect(search('jose')).toHaveLength(10);
  expect(search('jose')[0]?.requiresYearDisambiguation).toBe(true);
  expect(search('jose', { preferExactNames: true })[0]?.playerId).toBe('late');
});

it('retains eligibility precedence and fills all ten slots when a duplicate ID matches repeatedly', () => {
  const repeated = Array.from({ length: 12 }, (_, index) => ({
    id: 'same', displayName: 'Al ' + index, aliases: [], dailyEligibilityTier: 'none', mainDecade: '1990s',
  }));
  const roster = [
    ...repeated,
    ...Array.from({ length: 9 }, (_, i) => ({ id: String(i), displayName: 'Alan ' + i, aliases: [] })),
    { id: 'same', displayName: 'Zach Allen', aliases: [], dailyEligibilityTier: 'core', mainDecade: '1990s' },
  ];
  const matches = prepareCanonicalPlayerSearch(roster)('al');
  expect(matches).toEqual(searchCanonicalPlayers('al', roster));
  expect(matches).toHaveLength(10);
  expect(matches.find(row => row.playerId === 'same')?.displayName).toBe('Zach Allen');
});

it('preserves token order, accents, hidden middle names and exact alias priority', () => {
  const lookup = prepareCanonicalPlayerSearch([
    { id: 'alex', displayName: 'Alex Smith', aliases: [] },
    { id: 'john', displayName: 'John Smith', aliases: ['Al', 'The Big Guy'], fullName: 'John Alex Smith' },
    { id: 'jose', displayName: 'José Pedro Martínez', aliases: [] },
  ]);
  expect(lookup('al').map(row => row.playerId)).toEqual(['alex', 'john']);
  expect(lookup('al', { preferExactNames: true }).map(row => row.playerId)).toEqual(['john', 'alex']);
  expect(lookup('alex sm').map(row => row.playerId)).toEqual(['alex']);
  expect(lookup('big g')[0]?.playerId).toBe('john');
  expect(lookup('Jos.  Mar')[0]?.playerId).toBe('jose');
  expect(lookup('mar jos')).toEqual([]);
});

it('still disambiguates the tenth suggestion when its namesake falls outside the limit', () => {
  const earlier = { id: 'a', displayName: 'Alan Smith', aliases: [], firstYear: 1954 };
  const later = { id: 'b', displayName: 'Alan Smith', aliases: [], firstYear: 1995 };
  const stronger = Array.from({ length: 9 }, (_, i) => ({
    id: 'other-' + i, displayName: 'Alan Baker ' + i, aliases: [],
  }));
  for (const roster of [[later, ...stronger, earlier], [earlier, ...stronger, later]]) {
    const lookup = prepareCanonicalPlayerSearch(roster);
    for (const preferExactNames of [false, true]) {
      const matches = lookup('alan', { preferExactNames });
      expect(matches).toEqual(searchCanonicalPlayers('alan', roster, { preferExactNames }));
      expect(matches).toHaveLength(10);
      expect(matches[9]).toMatchObject({
        playerId: 'a', acceptedPlayerIds: ['a'], requiresYearDisambiguation: true,
        metadata: { firstYear: 1954 },
      });
      expect(lookup('alan smith', { preferExactNames }).map(row => row.playerId)).toEqual(['a', 'b']);
    }
  }
});

it('uses every normalized field and leaves collisions and token order to the matcher', () => {
  const roster = [
    { id: 'one', displayName: "José O’Neil", fullName: 'Paul Xavier Jones', aliases: ['The Q. Bee'] },
    { id: 'two', displayName: 'Tim Zed', aliases: ['99', 'Aaron C'] },
    { id: 'three', displayName: 'José O’Neil', aliases: ['A-Z'] },
  ];
  const lookup = prepareCanonicalPlayerSearch(roster);
  // 'p' and '0' have identical low five bits. Different fields can also supply
  // all the letters of a query without any single matching name.
  for (const query of ['0', 'p', '99', 'Jose One', 'Pau Jo', 'xav', 'q b', 'q be', 'z tim', 'tim c', 'az']) {
    for (const preferExactNames of [false, true]) {
      expect(lookup(query, { preferExactNames })).toEqual(searchCanonicalPlayers(query, roster, { preferExactNames }));
    }
  }
  expect(lookup('0')).toEqual([]);
  expect(lookup('tim c')).toEqual([]);
  expect(lookup('q be')[0]?.playerId).toBe('one');
  expect(lookup('Pau Jo')[0]?.playerId).toBe('one');
});

it('counts distinct identities rather than repeated rows for year disambiguation', () => {
  const player = { id: 'same', displayName: 'John Smith', aliases: ['Smitty'] };
  for (const other of [player, { ...player, id: 'another' }]) {
    const roster = [player, player, other];
    const lookup = prepareCanonicalPlayerSearch(roster);
    expect(lookup('smitty')).toEqual(searchCanonicalPlayers('smitty', roster));
    expect(lookup('smitty')[0]?.requiresYearDisambiguation).toBe(other === player ? undefined : true);
  }
});
