import { describe, expect, it, vi } from 'vitest';

// Mock only the source boundary; exercise the real shared engine and route.
vi.mock('../../../serverCanonicalData', () => ({
  getCanonicalSearchCandidates: () => [{
    id: 'ibp_9ca187df8e6aa4162534',
    displayName: 'Chase Utley',
    aliases: ['Chase Cameron Utley'],
    firstYear: 2003,
    lastYear: 2018,
    primaryPosition: '2B',
  }, {
    id: 'arod', displayName: 'Alex Rodriguez', aliases: ['A-Rod'],
  }, {
    id: 'roden', displayName: 'Alan Roden', aliases: [],
  }, {
    id: 'griffey-jr', displayName: 'Ken Griffey Jr.', aliases: [],
    firstYear: 1989, lastYear: 2010, teamsDisplay: 'CHA, CIN, SEA',
  }, {
    id: 'griffey-sr', displayName: 'Ken Griffey Sr.', aliases: [],
    firstYear: 1973, lastYear: 1991, teamsDisplay: 'ATL, CIN, NYA, SEA',
  }, {
    id: 'pedro-92', displayName: 'Pedro Martinez', aliases: [],
    firstYear: 1992, lastYear: 2009, teamsDisplay: 'BOS, LAN, MON, NYN, PHI',
  }, {
    id: 'pedro-93', displayName: 'Pedro Martinez', aliases: [],
    firstYear: 1993, lastYear: 1997, teamsDisplay: 'CIN, HOU, NYN, SDN',
  }],
}));
import { GET } from './route';

function autocomplete(query: string, lineup = false): ReturnType<typeof GET> {
  const url = new URL('https://example.test/api/players/search');
  url.searchParams.set('q', query);
  if (lineup) url.searchParams.set('context', 'lineup');
  return GET(new Request(url));
}

describe.each([false, true])('shared autocomplete (lineup context: %s)', lineup => {
  it('rejects hidden middle-name fragments while retaining natural displayed search', async () => {
    for (const [query, expected] of [['Cam u', []], ['chase u', ['Chase Utley']], ['utley', ['Chase Utley']]] as const) {
      const response = autocomplete(query, lineup);
      expect(response.status).toBe(200);
      const payload = await response.json() as { results: Array<{ displayName: string }> };
      expect(payload.results.map((p: { displayName: string }) => p.displayName)).toEqual(expected);
    }
  });

  it('still rejects initials-only answer enumeration', async () => {
    const response = autocomplete('c u', lineup);
    const payload = await response.json() as { results: unknown[] };
    expect(payload.results).toEqual([]);
  });
});

it('puts an exact nickname first only in the lineup picker', async () => {
  const daily = await autocomplete('A-Rod').json();
  const lineup = await autocomplete('A-Rod', true).json();
  expect(daily.results.map((player: { playerId: string }) => player.playerId)).toEqual(['roden', 'arod']);
  expect(lineup.results.map((player: { playerId: string }) => player.playerId)).toEqual(['arod', 'roden']);
});

it.each([
  ['Ken Griffey', [{ id: 'griffey-jr', first: 1989 }, { id: 'griffey-sr', first: 1973 }]],
  ['Pedro Martinez', [{ id: 'pedro-92', first: 1992 }, { id: 'pedro-93', first: 1993 }]],
])('keeps distinct careers visible for %s', async (query, players) => {
  const lineup = await autocomplete(query, true).json();
  expect(lineup.results).toMatchObject(players.map(({ id, first }) => ({
    playerId: id,
    metadata: { firstYear: first, teamsDisplay: expect.any(String) },
  })));
});
