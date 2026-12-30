import 'server-only';
import { cloneCustomLineupIssuedChallenge, validateCustomLineupPuzzleId, type CustomLineupIssuedChallenge } from '@initial-baseball/daily';
import { normalizeDailyTerminalAtBat } from '@initial-baseball/engine';
import type { DailyCompletedAtBat, Player } from '@initial-baseball/shared';
import type { CanonicalPlayerReveal } from '@initial-baseball/baseball-data/runtime';
import { inspectCustomAttemptAccess, type CanonicalCustomResolution, type CustomAttemptAccess } from './serverCanonicalCustomAttempt';
import type { CustomNineAttemptState } from './customNineAttemptRowCodec';
import { DailyProgressionTokenError, type DailyProgressionClaims } from './dailyProgressionToken';
import { getDailyProgressionSecret } from './dailyProgressionSecret';
import { DailyRuntimeRequestError, createDailyRuntimeService } from './dailyRuntimeService';
import { getCanonicalDailyPlayer } from './canonicalDailyPlayerLookup';
import { getCanonicalRevealReader } from './serverCanonicalData';
import { projectCustomNineAttemptHintBundle } from './serverCustomNineAttemptBootstrap';
import { CUSTOM_NINE_SESSION_DATE, materializeCustomNineSessionPuzzle } from './serverCustomNineBootstrap';
import { createCustomLineupV2ProgressionTokens } from './serverCustomLineupV2Bootstrap';
import { validCustomLineupV2SavedHistory } from './serverCustomLineupV2AttemptHints';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { createSupabaseCustomLineupV2IssuedReader } from './supabaseCustomLineupV2IssuedReader';
import { createSupabaseCustomLineupV2ReservationRepository,
  type CustomResultAccountScope } from './supabaseCustomLineupV2ReservationRepository';

type Repository = Pick<ReturnType<typeof createSupabaseCustomLineupV2ReservationRepository>, 'getByKey' | 'advanceHint' | 'advanceTerminal'>;
type Dependencies = {
  readChallenge: (id: string, env: Record<string, string | undefined>) => Promise<CustomLineupIssuedChallenge | null>;
  repository: (env: Record<string, string | undefined>, n: number, cap: 1 | 2 | 3, accountScope?: CustomResultAccountScope) => Repository;
  resolvePlayer: (id: string) => Player | null;
  getReveal: (id: string) => CanonicalPlayerReveal;
  getSecret: (env: Record<string, string | undefined>) => string;
};
const DEFAULT: Dependencies = {
  readChallenge: (id, env) => createSupabaseCustomLineupV2IssuedReader(createServerSupabaseClient(env)).getById(id),
  repository: (env, n, cap, scope) => createSupabaseCustomLineupV2ReservationRepository(createServerSupabaseClient(env), n, cap, scope),
  resolvePlayer: getCanonicalDailyPlayer,
  getReveal: id => getCanonicalRevealReader().getReveal(id),
  getSecret: getDailyProgressionSecret,
};

export type CustomLineupV2IncorrectGuessResult =
  | { kind: 'not_found' | 'invalid_credential' | 'invalid_progression' | 'completed' | 'conflict' }
  | { kind: 'incorrect'; progressionToken: string; revision: number; strikeCount: 1 | 2;
      hintBundle?: import('./dailyRuntimeContracts').DailyHintBundle }
  | { kind: 'terminal';
      result: Extract<Awaited<ReturnType<ReturnType<typeof createDailyRuntimeService>['resolveAtBat']>>['result'], { kind: 'correct' | 'strikeout' }>;
      reveal: NonNullable<Awaited<ReturnType<ReturnType<typeof createDailyRuntimeService>['resolveAtBat']>>['reveal']>;
      progressionToken: string; revision: number; completed: boolean;
      hintBundle: import('./dailyRuntimeContracts').DailyHintBundle | null };

function validScope(claims: DailyProgressionClaims, id: string, n: number, cap: 1 | 2 | 3): boolean {
  return claims.version === 1 && claims.rulesetVersion === 'points-v4'
    && claims.puzzleId === id && claims.puzzleDate === CUSTOM_NINE_SESSION_DATE
    && !claims.completed && claims.pitchNumber >= 1 && claims.pitchNumber <= n
    && claims.strikeCount >= 0 && claims.strikeCount < cap;
}
function exactIncorrectStep(before: DailyProgressionClaims, after: DailyProgressionClaims): boolean {
  return after.version === before.version && after.rulesetVersion === before.rulesetVersion
    && after.puzzleId === before.puzzleId && after.puzzleDate === before.puzzleDate
    && after.pitchNumber === before.pitchNumber && after.revealCount === before.revealCount
    && after.strikeCount === before.strikeCount + 1 && after.outCount === before.outCount
    && !after.completed;
}

/** Private, single-authority v2 resolution: no public HTTP consumer.
 * Every accepted guess must win the persisted revision CAS before any
 * distinguishable outcome is returned, including correct and terminal guesses.
 */
export function createServerCustomLineupV2IncorrectGuessService({
  environment = process.env, dependencies = DEFAULT, accountScope, resolution: snapshot,
}: { environment?: Record<string, string | undefined>; dependencies?: Dependencies;
  accountScope?: CustomResultAccountScope; resolution?: CanonicalCustomResolution } = {}) {
  return {
    async attempt(puzzleId: unknown, cookieHeader: CustomAttemptAccess, request: unknown, localHints = false)
      : Promise<CustomLineupV2IncorrectGuessResult> {
      if (typeof puzzleId !== 'string') return { kind: 'not_found' };
      try { validateCustomLineupPuzzleId(puzzleId); }
      catch { return { kind: 'not_found' }; }
      if (!request || typeof request !== 'object' || Array.isArray(request)) return { kind: 'invalid_progression' };
      const input = request as Record<string, unknown>;
      const giveUp = input.giveUp === true;
      if (typeof input.progressionToken !== 'string' || !input.progressionToken
        || input.progressionToken.length > 4096
        || (giveUp
          ? input.submittedPlayerId !== undefined
          : typeof input.submittedPlayerId !== 'string'
            || !/^ibp_[0-9a-f]{20}$/.test(input.submittedPlayerId))
        || Object.keys(input).some(key => key !== 'progressionToken'
          && key !== 'submittedPlayerId' && key !== 'giveUp')
        || (input.giveUp !== undefined && !giveUp)) {
        return { kind: 'invalid_progression' };
      }

      if (snapshot && (snapshot.access !== cookieHeader || snapshot.access.accountId !== accountScope
        || snapshot.access.challengeId !== puzzleId)) return { kind:'invalid_credential' };
      const row = snapshot ? snapshot.challenge : await dependencies.readChallenge(puzzleId, environment);
      if (row === null) return { kind: 'not_found' };
      const challenge = cloneCustomLineupIssuedChallenge(row);
      if (challenge.puzzleId !== puzzleId) throw new Error('Custom v2 incorrect challenge identity mismatch.');
      const n = challenge.canonicalPlayerIds.length;
      const secret = dependencies.getSecret(environment);
      const {creator,browser}=inspectCustomAttemptAccess(secret,cookieHeader,puzzleId,accountScope);
      if (creator !== 'unmarked' || browser.kind !== 'valid') return { kind: 'invalid_credential' };
      const tokens = createCustomLineupV2ProgressionTokens(secret);
      const token = input.progressionToken;
      let before: DailyProgressionClaims;
      try { before = tokens.verify(token); }
      catch (error) {
        if (error instanceof DailyProgressionTokenError) return { kind: 'invalid_progression' };
        throw error;
      }
      if (!validScope(before, puzzleId, n, challenge.strikeLimit)) return { kind: 'invalid_progression' };

      const repository = accountScope === undefined
        ? dependencies.repository(environment, n, challenge.strikeLimit)
        : dependencies.repository(environment, n, challenge.strikeLimit, accountScope);
      const state = snapshot ? snapshot.state : await repository.getByKey({
        challengeId: puzzleId, browserKeyDigest: browser.browserKeyDigest,
      });
      if (state === null || state.challengeId !== puzzleId || state.browserKeyDigest !== browser.browserKeyDigest
        || state.creatorSeen === true || (typeof cookieHeader==='object' && cookieHeader!==null
        && (state.attemptId!==cookieHeader.attemptId || state.resultAccount?.id!==accountScope
          || state.resultAccount?.verifiedRevision!==state.revision))) return { kind: 'invalid_credential' };
      if (state.status === 'completed') return { kind: 'completed' };
      // A Daily current-batter checkpoint may advance only hint depth. Compare
      // it to the actual durable anchor, not merely to a valid signed puzzle.
      // All newly revealed hints and the guess must win one original-state CAS.
      let durableClaims: DailyProgressionClaims;
      try { durableClaims = tokens.verify(state.currentProgressionToken); }
      catch (error) {
        if (error instanceof DailyProgressionTokenError) return { kind: 'invalid_progression' };
        throw error;
      }
      if (!validScope(durableClaims, puzzleId, n, challenge.strikeLimit)
        || !validCustomLineupV2SavedHistory(state, durableClaims, challenge)) {
        return { kind: 'invalid_progression' };
      }
      const additionalHints = before.revealCount - durableClaims.revealCount;
      if (additionalHints < 0
        || tokens.sign({ ...durableClaims, revealCount: before.revealCount }) !== token) {
        return { kind: 'conflict' };
      }

      const puzzle = materializeCustomNineSessionPuzzle(challenge, dependencies.resolvePlayer);
      const runtime = createDailyRuntimeService({
        createPuzzle: date => {
          if (date !== CUSTOM_NINE_SESSION_DATE) throw new Error('Invalid v2 incorrect date.');
          return puzzle;
        },
        progressionTokens: tokens,
        maxStrikes: challenge.strikeLimit,
        resolveLegacyPlayerId: () => { throw new DailyRuntimeRequestError('Legacy IDs unsupported.'); },
        getCanonicalReveal: id => {
          const reveal = dependencies.getReveal(id);
          if (reveal.playerId !== id) throw new Error('Custom v2 reveal identity mismatch.');
          return reveal;
        },
      });
      let resolved: Awaited<ReturnType<typeof runtime.resolveAtBat>>;
      try {
        resolved = await runtime.resolveAtBat({
          progressionToken: token,
          ...(giveUp ? { giveUp: true } : { submittedPlayerId: input.submittedPlayerId as string }),
        });
      } catch (error) {
        if (error instanceof DailyRuntimeRequestError) return { kind: 'invalid_progression' };
        throw error;
      }
      let after: DailyProgressionClaims;
      try { after = tokens.verify(resolved.progressionToken); }
      catch { throw new Error('Invalid Custom v2 signed successor.'); }
      if (resolved.result.kind === 'incorrect') {
        if (resolved.hintBundle === null || giveUp || resolved.reveal !== null
          || !exactIncorrectStep(before, after)
          || resolved.result.strikeCount !== after.strikeCount) {
          throw new Error('Invalid Custom v2 signed incorrect successor.');
        }
        const committed = await repository.advanceHint(state, resolved.progressionToken, additionalHints);
        if (committed.status === 'conflict') return { kind: 'conflict' };
        return {
          kind: 'incorrect', ...(localHints ? { hintBundle: resolved.hintBundle } : {}),
          progressionToken: committed.state.currentProgressionToken,
          revision: committed.state.revision, strikeCount: after.strikeCount as 1 | 2,
        };
      }

      const result = resolved.result;
      const resolution: DailyCompletedAtBat['resolution'] = giveUp ? 'give_up'
        : result.kind === 'correct' ? 'correct' : 'strikeout';
      const final = before.pitchNumber === n;
      const expectedOuts = Math.min(3, before.outCount + (result.kind === 'strikeout' ? 1 : 0));
      const frozenPitch = challenge.clueSnapshot.pitches[before.pitchNumber - 1];
      if (!frozenPitch || frozenPitch.pitchNumber !== before.pitchNumber
        || after.version !== before.version || after.rulesetVersion !== before.rulesetVersion
        || after.puzzleId !== before.puzzleId || after.puzzleDate !== before.puzzleDate
        || after.pitchNumber !== (final ? before.pitchNumber : before.pitchNumber + 1)
        || after.revealCount !== 0 || after.strikeCount !== 0
        || after.outCount !== expectedOuts || after.completed !== final
        || result.revealedCount !== before.revealCount
        || resolved.reveal === null
        || (final ? resolved.hintBundle !== null : resolved.hintBundle === null)
        || (result.kind === 'strikeout' && (!giveUp && before.strikeCount !== challenge.strikeLimit - 1))
        || (result.kind === 'correct' && giveUp)) {
        throw new Error('Invalid Custom v2 signed terminal successor.');
      }
      const fact: DailyCompletedAtBat = {
        pitchNumber: before.pitchNumber, initials: frozenPitch.initials,
        outcome: result.outcome, hintsRevealed: before.revealCount,
        wrongGuesses: resolution === 'strikeout' ? challenge.strikeLimit : before.strikeCount,
        resolution,
      };
      if (!normalizeDailyTerminalAtBat(fact, {
        pitchNumber: before.pitchNumber, initials: frozenPitch.initials,
      }, challenge.strikeLimit).ok) throw new Error('Invalid Custom v2 terminal fact.');
      const committed = await repository.advanceTerminal(state, resolved.progressionToken, fact, additionalHints);
      if (committed.status === 'conflict') return { kind: 'conflict' };
      return {
        kind: 'terminal', result, reveal: resolved.reveal,
        progressionToken: committed.state.currentProgressionToken,
        revision: committed.state.revision, completed: final,
        hintBundle: resolved.hintBundle === null || localHints
          ? resolved.hintBundle : projectCustomNineAttemptHintBundle(resolved.hintBundle),
      };
    },
  };
}
