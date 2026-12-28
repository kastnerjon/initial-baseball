import type { Player } from '@initial-baseball/shared';
import { normalizeGuess } from './normalizeGuess.js';

export type PlayerSearchResult = {
  playerId: string;
  acceptedPlayerIds: string[];
  displayName: string;
  fullName: string;
  requiresYearDisambiguation?: boolean;
  metadata?: {
    dailyEligibilityTier?: Player['dailyEligibilityTier'];
    firstYear?: number | null;
    lastYear?: number | null;
    mainDecade?: string;
    primaryPosition?: string;
    playerType?: string;
    teamsDisplay?: string;
  };
};

export type PlayerSearchCandidate = {
  id: string;
  displayName: string;
  fullName?: string;
  aliases: string[];
  primaryPosition?: string | null;
  firstYear?: number | null;
  lastYear?: number | null;
  teamsDisplay?: string;
  playerType?: string;
};

type PlayerSearchMatch = {
  matchSourcePriority: number;
  matchPriority: 0 | 1;
  bestIndex: number;
};

type RankedPlayerSearchResult = PlayerSearchResult & PlayerSearchMatch;

const SEARCH_RESULT_LIMIT = 10;
const ELIGIBILITY_PRIORITIES: Record<Player['dailyEligibilityTier'], number> = {
  core: 0,
  extended: 1,
  none: 2,
};

export function searchPlayers(query: string, players: Player[]): PlayerSearchResult[] {
  return searchPlayerCandidates(query, players, true);
}

export function searchCanonicalPlayers(
  query: string,
  players: readonly PlayerSearchCandidate[],
  options?: { preferExactNames?: boolean },
): PlayerSearchResult[] {
  return searchPlayerCandidates(query, players, false, options?.preferExactNames === true);
}

function normalizedFields(player: PlayerSearchCandidate) {
  const fields = [{ normalizedField: normalizeGuess(player.displayName), matchSourcePriority: 0 }];
  // The identical fallback full name can never outrank the display name.
  if (player.fullName && player.fullName !== player.displayName) {
    fields.push({ normalizedField: normalizeGuess(player.fullName), matchSourcePriority: 1 });
  }
  for (const alias of player.aliases) {
    fields.push({ normalizedField: normalizeGuess(alias), matchSourcePriority: 2 });
  }
  return fields;
}

type PreparedSearch = {
  fields: ReturnType<typeof normalizedFields>[];
  counts: Map<string, number>;
};

/** Bind to one immutable roster. Never retain queries, results or user state. */
export function prepareCanonicalPlayerSearch(players: readonly PlayerSearchCandidate[]) {
  const prepared = { fields: players.map(normalizedFields), counts: buildPlayerCountsByVisibleName(players) };
  return (query: string, options?: { preferExactNames?: boolean }) =>
    searchPlayerCandidates(query, players, false, options?.preferExactNames === true, prepared);
}

function searchPlayerCandidates(
  query: string,
  players: readonly PlayerSearchCandidate[],
  collapseSameVisibleName: boolean,
  preferExactNames = false,
  prepared?: PreparedSearch,
): PlayerSearchResult[] {
  const normalizedQuery = normalizeGuess(query);

  // Initials alone must not enumerate players matching the game's opening clue.
  if (!normalizedQuery || /^[a-z](?: [a-z])+$/.test(normalizedQuery)) {
    return [];
  }

  const acceptedPlayerIdsByVisibleName = collapseSameVisibleName
    ? buildAcceptedPlayerIdsByVisibleName(players)
    : new Map<string, string[]>();
  const playerCountsByVisibleName = prepared?.counts ?? buildPlayerCountsByVisibleName(players);
  const rankedResults = players
    .map((player, index) => rankPlayerSearchResult(
      normalizedQuery,
      player,
      acceptedPlayerIdsByVisibleName,
      playerCountsByVisibleName,
      collapseSameVisibleName,
      preferExactNames,
      prepared?.fields[index] ?? normalizedFields(player),
    ))
    .filter((result): result is RankedPlayerSearchResult => result !== null)
    .sort(compareRankedResults);

  return dedupeRankedResults(rankedResults, collapseSameVisibleName)
    .slice(0, SEARCH_RESULT_LIMIT);
}

function rankPlayerSearchResult(
  query: string,
  player: PlayerSearchCandidate,
  acceptedPlayerIdsByVisibleName: Map<string, string[]>,
  playerCountsByVisibleName: Map<string, number>,
  collapseSameVisibleName: boolean,
  preferExactNames: boolean,
  fields: ReturnType<typeof normalizedFields>,
): RankedPlayerSearchResult | null {
  const fullName = player.fullName ?? player.displayName;
  const bestMatch = getBestSearchMatch(query, fields, preferExactNames);

  if (bestMatch === null) {
    return null;
  }

  const normalizedDisplayName = normalizeGuess(player.displayName);
  const requiresYearDisambiguation = !collapseSameVisibleName
    && (playerCountsByVisibleName.get(normalizedDisplayName) ?? 0) > 1;
  const metadata: NonNullable<PlayerSearchResult['metadata']> = {
    firstYear: player.firstYear ?? null,
    lastYear: player.lastYear ?? null,
    primaryPosition: player.primaryPosition ?? 'Unknown',
  };
  if (isLegacyPlayer(player)) {
    metadata.dailyEligibilityTier = player.dailyEligibilityTier;
    metadata.mainDecade = player.mainDecade;
  }
  if (player.playerType !== undefined) metadata.playerType = player.playerType;
  if (player.teamsDisplay !== undefined) metadata.teamsDisplay = player.teamsDisplay;

  return {
    playerId: player.id,
    acceptedPlayerIds: collapseSameVisibleName
      ? acceptedPlayerIdsByVisibleName.get(normalizedDisplayName) ?? [player.id]
      : [player.id],
    displayName: player.displayName,
    fullName,
    ...(requiresYearDisambiguation ? { requiresYearDisambiguation: true } : {}),
    metadata,
    ...bestMatch,
  };
}

function getBestSearchMatch(
  query: string,
  searchableFields: ReturnType<typeof normalizedFields>,
  preferExactNames: boolean,
): PlayerSearchMatch | null {
  let bestMatch: PlayerSearchMatch | null = null;

  for (const { normalizedField, matchSourcePriority } of searchableFields) {
    // Alternate names must not make a hidden middle name look like a given name.
    // Keep one-word nicknames searchable; displayed names retain normal matching.
    if (matchSourcePriority > 0 && query.includes(' ')) {
      const firstToken = query.split(' ')[0] ?? '';
      const startsWithQuery = normalizedField.startsWith(firstToken)
        || (matchSourcePriority === 2 && normalizedField.startsWith('the ' + firstToken));
      if (!startsWithQuery) continue;
    }
    const bestIndex = getSearchMatchIndex(query, normalizedField);

    if (bestIndex === null) {
      continue;
    }

    const match: PlayerSearchMatch = {
      // Put exact display names, full names and aliases ahead of loose matches.
      matchSourcePriority: preferExactNames && normalizedField !== query
        ? matchSourcePriority + 3
        : matchSourcePriority,
      matchPriority: bestIndex === 0 ? 0 : 1,
      bestIndex,
    };

    if (bestMatch === null || compareSearchMatches(match, bestMatch) < 0) {
      bestMatch = match;
    }
  }

  return bestMatch;
}

function getSearchMatchIndex(query: string, field: string): number | null {
  const directIndex = field.indexOf(query);

  if (directIndex >= 0) {
    return directIndex;
  }

  // A single token prefix would already have matched indexOf above.
  return query.includes(' ') ? getTokenOrderMatchIndex(query, field) : null;
}

function getTokenOrderMatchIndex(query: string, field: string): number | null {
  const queryTokens = query.split(' ').filter(Boolean);
  const fieldTokens = field.split(' ').filter(Boolean);
  let nextFieldTokenIndex = 0;
  let firstMatchIndex: number | null = null;

  for (const queryToken of queryTokens) {
    const matchedFieldTokenIndex = fieldTokens.findIndex((fieldToken, index) => (
      index >= nextFieldTokenIndex && fieldToken.startsWith(queryToken)
    ));

    if (matchedFieldTokenIndex < 0) {
      return null;
    }

    const matchedFieldToken = fieldTokens[matchedFieldTokenIndex];

    if (matchedFieldToken === undefined) {
      return null;
    }

    if (firstMatchIndex === null) {
      firstMatchIndex = field.indexOf(matchedFieldToken);
    }

    nextFieldTokenIndex = matchedFieldTokenIndex + 1;
  }

  return firstMatchIndex;
}

function buildAcceptedPlayerIdsByVisibleName(players: readonly PlayerSearchCandidate[]): Map<string, string[]> {
  const playersByVisibleName = new Map<string, PlayerSearchCandidate[]>();

  for (const player of players) {
    const visibleNameKey = normalizeGuess(player.displayName);
    const visibleNamePlayers = playersByVisibleName.get(visibleNameKey) ?? [];
    visibleNamePlayers.push(player);
    playersByVisibleName.set(visibleNameKey, visibleNamePlayers);
  }

  return new Map([...playersByVisibleName.entries()].map(([visibleNameKey, visibleNamePlayers]) => [
    visibleNameKey,
    visibleNamePlayers
      .sort(compareAcceptedPlayerIdCandidates)
      .map((player) => player.id),
  ]));
}

function buildPlayerCountsByVisibleName(
  players: readonly PlayerSearchCandidate[],
): Map<string, number> {
  const playerIdsByVisibleName = new Map<string, Set<string>>();

  for (const player of players) {
    const visibleNameKey = normalizeGuess(player.displayName);
    const playerIds = playerIdsByVisibleName.get(visibleNameKey) ?? new Set<string>();
    playerIds.add(player.id);
    playerIdsByVisibleName.set(visibleNameKey, playerIds);
  }

  return new Map([...playerIdsByVisibleName.entries()].map(([visibleNameKey, playerIds]) => [
    visibleNameKey,
    playerIds.size,
  ]));
}

function compareAcceptedPlayerIdCandidates(left: PlayerSearchCandidate, right: PlayerSearchCandidate): number {
  return (
    getCandidateEligibilityPriority(left) - getCandidateEligibilityPriority(right)
    || left.displayName.localeCompare(right.displayName)
    || (left.fullName ?? left.displayName).localeCompare(right.fullName ?? right.displayName)
    || left.id.localeCompare(right.id)
  );
}

function compareSearchMatches(left: PlayerSearchMatch, right: PlayerSearchMatch): number {
  return (
    left.matchSourcePriority - right.matchSourcePriority
    || left.matchPriority - right.matchPriority
    || left.bestIndex - right.bestIndex
  );
}

function compareRankedResults(left: RankedPlayerSearchResult, right: RankedPlayerSearchResult): number {
  return (
    compareSearchMatches(left, right)
    || left.displayName.localeCompare(right.displayName)
    || left.playerId.localeCompare(right.playerId)
  );
}

function dedupeRankedResults(
  results: RankedPlayerSearchResult[],
  collapseSameVisibleName: boolean,
): PlayerSearchResult[] {
  const playerIdDedupedResults = dedupeBy(results, (result) => result.playerId);
  const visibleResults = collapseSameVisibleName
    ? dedupeBy(playerIdDedupedResults, (result) => normalizeGuess(result.displayName))
    : playerIdDedupedResults;
  const fullNameDedupedResults = collapseSameVisibleName
    ? dedupeBy(visibleResults, (result) => normalizeGuess(result.fullName))
    : visibleResults;

  return fullNameDedupedResults
    .sort(compareRankedResults)
    .map(({
      matchSourcePriority: _matchSourcePriority,
      matchPriority: _matchPriority,
      bestIndex: _bestIndex,
      ...result
    }) => result);
}

function dedupeBy(
  results: RankedPlayerSearchResult[],
  getDedupeKey: (result: RankedPlayerSearchResult) => string,
): RankedPlayerSearchResult[] {
  const selectedResults = new Map<string, RankedPlayerSearchResult>();

  for (const result of results) {
    const dedupeKey = getDedupeKey(result);
    const existingResult = selectedResults.get(dedupeKey);

    if (existingResult === undefined || compareDuplicateCandidates(result, existingResult) < 0) {
      selectedResults.set(dedupeKey, result);
    }
  }

  return Array.from(selectedResults.values());
}

function compareDuplicateCandidates(left: RankedPlayerSearchResult, right: RankedPlayerSearchResult): number {
  return (
    getEligibilityPriority(left) - getEligibilityPriority(right)
    || compareRankedResults(left, right)
  );
}

function getEligibilityPriority(result: PlayerSearchResult): number {
  return ELIGIBILITY_PRIORITIES[result.metadata?.dailyEligibilityTier ?? 'none'];
}

function getCandidateEligibilityPriority(player: PlayerSearchCandidate): number {
  if (!isLegacyPlayer(player)) {
    return ELIGIBILITY_PRIORITIES.none;
  }
  return ELIGIBILITY_PRIORITIES[player.dailyEligibilityTier];
}

function isLegacyPlayer(player: PlayerSearchCandidate): player is Player {
  return 'dailyEligibilityTier' in player && 'mainDecade' in player;
}
