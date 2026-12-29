import type { CanonicalRuntimeAccessor } from '@initial-baseball/baseball-data/runtime';

// Both the live route and static web build project the same public candidate fields.
export function buildCanonicalSearchCandidates(runtime: CanonicalRuntimeAccessor) {
  return runtime.getPlayerIndex().map(player => ({
    id: player.playerId,
    displayName: player.displayName,
    aliases: player.aliases,
    playerType: player.playerType,
    primaryPosition: player.primaryPosition,
    firstYear: player.firstSeason,
    lastYear: player.lastSeason,
    teamsDisplay: player.teamIds.join(', '),
  }));
}
