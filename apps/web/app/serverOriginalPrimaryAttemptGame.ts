import 'server-only';
import { readMarkedOriginalPrimary } from './serverAuthoritativeOriginalPrimary';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { createSupabaseOriginalPrimaryAttemptStore } from './supabaseOriginalPrimaryAttemptStore';
import { createOriginalPrimaryAttemptGame } from './originalPrimaryAttemptGame';
import { createDailyProgressionTokenCodec } from './dailyProgressionToken';
import { getCanonicalRuntime, getCanonicalRevealReader } from './serverCanonicalData';
import type { readOriginalPrimaryAttemptSigningKeys } from './originalPrimaryAttemptSigningKeys';

/** Only the existing authoritative frozen reader can supply server gameplay content. */
export async function createServerOriginalPrimaryAttemptGame(input: {
  puzzleId: string; date: string; browserKeyDigest: string; verifiedAccountId: string | null;
  signing: ReturnType<typeof readOriginalPrimaryAttemptSigningKeys>;
}) {
  const client = createServerSupabaseClient();
  const frozen = await readMarkedOriginalPrimary(client, input.date, input.puzzleId);
  if (!frozen || frozen.originalPrimarySealed !== true) throw Error('Original Primary unavailable.');
  const game = createOriginalPrimaryAttemptGame({
    frozenPuzzle: frozen, browserKeyDigest: input.browserKeyDigest, verifiedAccountId: input.verifiedAccountId,
    progressionTokens: createDailyProgressionTokenCodec(input.signing.innerActive, 9, input.signing.innerLegacy),
    secret: input.signing.active, legacyVerificationSecrets: input.signing.legacy,
    now: () => new Date(), store: createSupabaseOriginalPrimaryAttemptStore(client),
    resolveLegacyPlayerId: id => getCanonicalRuntime().requireCanonicalPlayerId(id),
    getCanonicalReveal: id => getCanonicalRevealReader().getReveal(id),
  });
  return { ...game, async readScorecard() {
    const card = await game.readScorecard();
    if (!card) return null;
    // Only resolved terminal names are returned; never project future answers.
    const resolvedNames = card.atBats.map(fact => {
      const pitch = frozen.pitches[fact.pitchNumber - 1];
      if (!pitch || pitch.pitchNumber !== fact.pitchNumber || pitch.player.initials !== fact.initials)
        throw Error('Original Primary scorecard unavailable.');
      return pitch.player.displayName;
    });
    return { ...card, rulesetVersion: 'points-v4' as const, resolvedNames };
  } };
}
