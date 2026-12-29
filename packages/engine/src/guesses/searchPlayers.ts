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

// A match must contain every normalized query character. A bit collision
// only causes an extra check. The ordinary matcher decides all results.
function characterMask(text: string): number {
  let mask = 0;
  for (let i = 0; i < text.length; i++) mask |= 1 << (text.charCodeAt(i) & 31);
  return mask;
}

type PreparedSearch = {
  masks: Int32Array;
  fields: ReturnType<typeof normalizedFields>[];
  counts: Map<string, number>;
  uniqueIds: boolean;
};

/** Bind to one immutable roster. Never retain queries, results or user state. */
export function prepareCanonicalPlayerSearch(players: readonly PlayerSearchCandidate[]) {
  // Count rows in this pass. Only duplicate IDs need distinct-ID sets per name.
  const ids = new Set<string>();
  const counts = new Map<string, number>();
  const masks = new Int32Array(players.length);
  const fields = players.map((player, index) => {
    const row = normalizedFields(player);
    ids.add(player.id);
    const name = row[0]?.normalizedField ?? '';
    counts.set(name, (counts.get(name) ?? 0) + 1);
    let mask = 0;
    for (const field of row) mask |= characterMask(field.normalizedField);
    masks[index] = mask;
    return row;
  });
  const uniqueIds = ids.size === players.length;
  const prepared = {
    fields, masks, uniqueIds,
    counts: uniqueIds ? counts : buildPlayerCountsByVisibleName(players, fields),
  };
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
  const tokens = normalizedQuery.includes(' ') ? normalizedQuery.split(' ') : null;
  const rankedResults: RankedPlayerSearchResult[] = [];
  // Only the unique-ID canonical roster has no later eligibility or grouping decision.
  // In that case a candidate below tenth place can never enter the final response.
  const bounded = prepared?.uniqueIds === true && !collapseSameVisibleName;
  const mask = prepared ? characterMask(normalizedQuery) : 0;
  for (let index = 0; index < players.length; index++) {
    if (prepared && (prepared.masks[index]! & mask) !== mask) continue;
    const player = players[index]!;
    const fields = prepared?.fields[index] ?? normalizedFields(player);
    const match = getBestSearchMatch(normalizedQuery, fields, preferExactNames, tokens);
    if (!match) continue;
    const cutoff = bounded ? rankedResults[SEARCH_RESULT_LIMIT - 1] : undefined;
    if (cutoff) {
      const rank = { ...match, displayName: player.displayName, playerId: player.id };
      if (compareRankedResults(rank, cutoff) >= 0) continue;
      rankedResults.pop();
    }
    rankedResults.push(createRankedResult(player, match, fields[0]?.normalizedField ?? '',
      acceptedPlayerIdsByVisibleName, playerCountsByVisibleName, collapseSameVisibleName));
    if (bounded && rankedResults.length === SEARCH_RESULT_LIMIT) rankedResults.sort(compareRankedResults);
  }

  return dedupeRankedResults(rankedResults.sort(compareRankedResults), collapseSameVisibleName);
}

function createRankedResult(
  player: PlayerSearchCandidate,
  bestMatch: PlayerSearchMatch,
  normalizedDisplayName: string,
  acceptedPlayerIdsByVisibleName: Map<string, string[]>,
  playerCountsByVisibleName: Map<string, number>,
  collapseSameVisibleName: boolean,
): RankedPlayerSearchResult {
  const fullName = player.fullName ?? player.displayName;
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
  tokens: string[] | null,
): PlayerSearchMatch | null {
  let bestMatch: PlayerSearchMatch | null = null;

  for (const { normalizedField, matchSourcePriority } of searchableFields) {
    // Alternate names must not make a hidden middle name look like a given name.
    // Keep one-word nicknames searchable; displayed names retain normal matching.
    if (matchSourcePriority > 0 && tokens) {
      const firstToken = tokens[0] ?? '';
      const startsWithQuery = normalizedField.startsWith(firstToken)
        || (matchSourcePriority === 2 && normalizedField.startsWith('the ' + firstToken));
      if (!startsWithQuery) continue;
    }
    let bestIndex = normalizedField.indexOf(query);
    if (bestIndex < 0) {
      // A prefix match in token order still has to contain the first token.
      if (!tokens || !normalizedField.includes(tokens[0] ?? '')) continue;
      const orderedIndex = getTokenOrderMatchIndex(tokens, normalizedField);
      if (orderedIndex === null) continue;
      bestIndex = orderedIndex;
    }

    const match: PlayerSearchMatch = {
      // Put exact display names, full names and aliases ahead of loose matches.
      matchSourcePriority: preferExactNames && normalizedField !== query
        ? matchSourcePriority + 3
        : matchSourcePriority,
      matchPriority: bestIndex === 0 ? 0 : 1,
      bestIndex,
    };

    // Only the display field can have priority zero. Exact-name mode demotes loose matches.
    if (match.matchSourcePriority === 0) return match;
    if (bestMatch === null || compareSearchMatches(match, bestMatch) < 0) {
      bestMatch = match;
    }
  }

  return bestMatch;
}

function getTokenOrderMatchIndex(queryTokens: string[], field: string): number | null {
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
  fields?: PreparedSearch['fields'],
): Map<string, number> {
  const playerIdsByVisibleName = new Map<string, Set<string>>();

  for (const [index, player] of players.entries()) {
    const visibleNameKey = fields?.[index]?.[0]?.normalizedField ?? normalizeGuess(player.displayName);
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

type SearchRank = PlayerSearchMatch & Pick<PlayerSearchResult, 'displayName' | 'playerId'>;

function compareRankedResults(left: SearchRank, right: SearchRank): number {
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
    .slice(0, SEARCH_RESULT_LIMIT)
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
