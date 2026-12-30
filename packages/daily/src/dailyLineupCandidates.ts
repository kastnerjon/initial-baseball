import type { Player } from '@initial-baseball/shared';
import type { DailyLineupCandidate } from './dailyLineupQuality';
import { comparePlayersByRecognizability, type ResolveCanonicalPlayerId } from './dailyPuzzleSelection';

export function createCanonicalDailyLineupCandidates(
  rankedPlayers: readonly Player[],
  resolveCanonicalPlayerId: ResolveCanonicalPlayerId,
): DailyLineupCandidate[] {
  return createCanonicalCandidates(rankedPlayers, resolveCanonicalPlayerId, 'dense-canonical');
}

export function createCanonicalDailyEditorialCandidates(
  automaticCandidates: readonly DailyLineupCandidate[],
  editorialPlayers: readonly Player[],
  resolveCanonicalPlayerId: ResolveCanonicalPlayerId,
): DailyLineupCandidate[] {
  const automaticByCanonicalId = new Map(
    automaticCandidates.map(candidate => [candidate.canonicalPlayerId, candidate]),
  );

  return createCanonicalCandidates(editorialPlayers, resolveCanonicalPlayerId, 'dense-canonical')
    .flatMap((candidate) => {
      const automaticCandidate = automaticByCanonicalId.get(candidate.canonicalPlayerId);
      if (automaticCandidate !== undefined) return [automaticCandidate];
      if (!candidate.revealReady) return [];

      return [{
        ...candidate,
        recognizabilityRank: null,
      }];
    });
}

/**
 * Restoring an issued lineup needs a player per identity, never a global rank.
 * The first player in the stable ranked list is the best within that identity.
 * Keep the first on ties. Editorial order and manual eligibility stay shared.
 */
export function createCanonicalDailyPlayerLookup(
  eligiblePlayers: readonly Player[],
  editorialPlayers: readonly Player[],
  resolveCanonicalPlayerId: ResolveCanonicalPlayerId,
): ReadonlyMap<string, Player> {
  const best = new Map<string, DailyLineupCandidate>();
  for (const player of eligiblePlayers) {
    const canonicalPlayerId = resolveCanonicalPlayerId(player.id);
    if (canonicalPlayerId === null) continue;
    const current = best.get(canonicalPlayerId);
    if (current && comparePlayersByRecognizability(player, current.player) >= 0) continue;
    best.set(canonicalPlayerId, {
      canonicalPlayerId, player, revealReady: isRevealReady(player), recognizabilityRank: null,
    });
  }

  const candidates = createCanonicalDailyEditorialCandidates(
    [...best.values()], editorialPlayers, resolveCanonicalPlayerId,
  );
  return new Map(candidates.map(candidate => [candidate.canonicalPlayerId, candidate.player]));
}

export function createLegacySourceRankCanonicalDailyLineupCandidates(
  rankedPlayers: readonly Player[],
  resolveCanonicalPlayerId: ResolveCanonicalPlayerId,
): DailyLineupCandidate[] {
  return createCanonicalCandidates(rankedPlayers, resolveCanonicalPlayerId, 'source-rank');
}

function createCanonicalCandidates(
  rankedPlayers: readonly Player[],
  resolveCanonicalPlayerId: ResolveCanonicalPlayerId,
  rankMode: 'dense-canonical' | 'source-rank',
): DailyLineupCandidate[] {
  const candidatesByCanonicalId = new Map<string, DailyLineupCandidate>();

  rankedPlayers.forEach((player, sourceIndex) => {
    const canonicalPlayerId = resolveCanonicalPlayerId(player.id);
    if (canonicalPlayerId === null || candidatesByCanonicalId.has(canonicalPlayerId)) return;

    const canonicalRank = candidatesByCanonicalId.size + 1;
    candidatesByCanonicalId.set(canonicalPlayerId, {
      canonicalPlayerId,
      player,
      recognizabilityRank: rankMode === 'dense-canonical' ? canonicalRank : sourceIndex + 1,
      revealReady: isRevealReady(player),
    });
  });

  return [...candidatesByCanonicalId.values()];
}

function isRevealReady(player: Player): boolean {
  return player.displayName.trim().length > 0
    && player.primaryPosition.trim().length > 0
    && player.firstYear !== null
    && player.lastYear !== null
    && player.careerStats !== null;
}
