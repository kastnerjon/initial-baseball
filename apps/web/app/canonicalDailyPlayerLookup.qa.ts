import { isDeepStrictEqual } from 'node:util';
import { baseballPlayers, dailyEligiblePlayers } from '@initial-baseball/baseball-data';
import {
  createCanonicalDailyEditorialCandidates,
  createCanonicalDailyLineupCandidates,
  createCanonicalDailyPlayerLookup,
  rankPlayersByRecognizability,
} from '@initial-baseball/daily';
import { prepareCanonicalPlayerSearch, searchCanonicalPlayers } from '@initial-baseball/engine';
import { expect, it, vi } from 'vitest';
import { getCanonicalDailyPlayer } from './canonicalDailyPlayerLookup';
import { createDailyPlayerIdResolver, getCanonicalSearchCandidates, resolveCanonicalPlayerId } from './serverCanonicalData';

vi.mock('server-only', () => ({}));

it('restores the same player for every real canonical Daily identity as the ranked lookup', () => {
  // Exercise the cold server adapter before the reference path loads the full index.
  const compact = createDailyPlayerIdResolver();
  expect(getCanonicalDailyPlayer('missing:lookup-fixture')).toBeNull();
  const ranked = createCanonicalDailyLineupCandidates(
    rankPlayersByRecognizability(dailyEligiblePlayers), resolveCanonicalPlayerId,
  );
  const previous = createCanonicalDailyEditorialCandidates(ranked, baseballPlayers, resolveCanonicalPlayerId);
  const lookup = createCanonicalDailyPlayerLookup(dailyEligiblePlayers, baseballPlayers, compact);
  expect(previous.length).toBeGreaterThan(0);
  expect([...lookup.keys()]).toEqual(previous.map(candidate => candidate.canonicalPlayerId));
  const mismatches = previous.filter(({ canonicalPlayerId, player }) =>
    lookup.get(canonicalPlayerId) !== player || getCanonicalDailyPlayer(canonicalPlayerId) !== player,
  );
  expect(mismatches.length).toBe(0);
  expect(createDailyPlayerIdResolver()).toBe(resolveCanonicalPlayerId);
});

it('matches the unfiltered search on the generated roster for guesses and lineup editing', () => {
  const players = getCanonicalSearchCandidates();
  expect(players.length).toBeGreaterThan(0);
  const search = prepareCanonicalPlayerSearch(players);
  // Fixed probes only. Never record player queries or print the roster.
  const queries = ['a', 'ma', 'j d', 'jd d', 'jose', 'jos m', "O'Ne", 'jose ram', 'the k', '99', 'xzzx'];
  for (const preferExactNames of [false, true]) {
    for (const query of queries) {
      const expected = searchCanonicalPlayers(query, players, { preferExactNames });
      expect(isDeepStrictEqual(search(query, { preferExactNames }), expected), query).toBe(true);
    }
  }
});
