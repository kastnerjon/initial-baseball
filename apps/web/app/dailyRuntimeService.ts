import {
  isCanonicalPlayerIdFormat,
  type CanonicalPlayerReveal,
  type CanonicalRuntimeAccessor,
} from '@initial-baseball/baseball-data/runtime';
import { getGuessOutcome, isDailyGameComplete } from '@initial-baseball/engine';
import {
  CURRENT_DAILY_RULESET_VERSION,
  POINTS_V4_DAILY_RULESET_VERSION,
  type DailyGuessResult,
  type DailyPuzzle,
  type DailyPublicPuzzle,
  type DailyRevealCount,
} from '@initial-baseball/shared';
import { createCanonicalRevealViewModel } from './canonicalRevealViewModel';
import {
  DailyProgressionTokenError,
  type DailyProgressionClaims,
  type DailyProgressionTokenCodec,
} from './dailyProgressionToken';
import type {
  DailyBootstrapRulesetVersion,
  DailyHintBundle,
  DailyResolutionRequest,
  DailyRuntimeService,
  DailyRuntimePuzzle,
} from './dailyRuntimeContracts';

type CreateDailyRuntimeServiceInput = {
  canonicalRuntime?: CanonicalRuntimeAccessor;
  resolveLegacyPlayerId?: (playerId: string) => string;
  getCanonicalReveal?: (canonicalPlayerId: string) => CanonicalPlayerReveal;
  createPuzzle: (date: string) => Promise<DailyRuntimePuzzle> | DailyRuntimePuzzle;
  progressionTokens: DailyProgressionTokenCodec;
  /** Trusted server-owned setting; Daily remains at three by default. */
  maxStrikes?: 1 | 2 | 3;
  /** Opt-in transport policy. Official exact-ID play follows the production bundle UX. */
  hintTransport?: 'legacy-bundle' | 'on-demand';
};

type AuthorizedProgression = {
  claims: DailyProgressionClaims;
  puzzle: DailyPuzzle;
  pitch: DailyPuzzle['pitches'][number];
};

export class DailyRuntimeRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DailyRuntimeRequestError';
  }
}

/**
 * Resolve Daily play against server-owned puzzles and signed progression.
 * Legacy clients receive bundled hints; on-demand clients must explicitly
 * reveal the next clue and resume with its successor token.
 */
export function createDailyRuntimeService(input: CreateDailyRuntimeServiceInput): DailyRuntimeService {
  return buildDailyRuntimeService(input);
}

/** Bind a shared gameplay runtime to one publication. The reader owns release-date eligibility. */
export function createExactIdDailyRuntimeService(
  input: Pick<CreateDailyRuntimeServiceInput, 'progressionTokens'> & {
    canonicalRuntime: CanonicalRuntimeAccessor;
    puzzleId: string;
    readEligiblePuzzle: (puzzleId: string) => Promise<DailyPuzzle | null>;
  },
): DailyRuntimeService {
  const { puzzleId, readEligiblePuzzle, canonicalRuntime, progressionTokens } = input;
  return buildDailyRuntimeService({
    canonicalRuntime,
    progressionTokens,
    hintTransport: 'legacy-bundle',
    async createPuzzle() {
      const puzzle = await readEligiblePuzzle(puzzleId);
      if (!puzzle || puzzle.id !== puzzleId) {
        throw new DailyRuntimeRequestError('Official Daily edition unavailable.');
      }
      return puzzle;
    },
  }, puzzleId);
}

function buildDailyRuntimeService(
  input: CreateDailyRuntimeServiceInput,
  expectedPuzzleId?: string,
): DailyRuntimeService {
  const { canonicalRuntime, createPuzzle, progressionTokens } = input;
  const maxStrikes = input.maxStrikes ?? 3;
  const hintTransport = input.hintTransport ?? 'legacy-bundle';
  if (hintTransport !== 'legacy-bundle' && hintTransport !== 'on-demand') {
    throw new Error('Unsupported Daily hint transport policy.');
  }
  if (maxStrikes !== 1 && maxStrikes !== 2 && maxStrikes !== 3) {
    throw new Error('Unsupported server-owned strike limit.');
  }
  const resolveLegacyPlayerId = input.resolveLegacyPlayerId
    ?? (playerId => requireConfiguredRuntime(canonicalRuntime).requireCanonicalPlayerId(playerId));
  const getCanonicalReveal = input.getCanonicalReveal
    ?? (playerId => requireConfiguredRuntime(canonicalRuntime).getReveal(playerId));

  async function createCanonicalPuzzle(date: string): Promise<DailyRuntimePuzzle> {
    const puzzle = await createPuzzle(date);
    if (puzzle.puzzleDate !== date) {
      throw new DailyRuntimeRequestError(`Daily puzzle ${puzzle.id} does not match requested date ${date}.`);
    }
    if (puzzle.pitches.every(pitch => isCanonicalPlayerIdFormat(pitch.player.playerId))) return puzzle;
    if (canonicalRuntime === undefined) {
      throw new DailyRuntimeRequestError(`Daily puzzle ${puzzle.id} contains a non-canonical player ID.`);
    }
    return {
      ...puzzle,
      pitches: puzzle.pitches.map(pitch => ({
        ...pitch,
        player: {
          ...pitch.player,
          playerId: canonicalRuntime.requireCanonicalPlayerId(pitch.player.playerId),
        },
      })),
    };
  }

  async function requireAuthorizedProgression(progressionToken: string): Promise<AuthorizedProgression> {
    let claims: DailyProgressionClaims;
    try {
      claims = progressionTokens.verify(progressionToken);
    } catch (error) {
      if (error instanceof DailyProgressionTokenError) {
        throw new DailyRuntimeRequestError('Invalid Daily progression token.');
      }
      throw error;
    }
    if (expectedPuzzleId !== undefined && (
      claims.puzzleId !== expectedPuzzleId || claims.rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION
    )) {
      throw new DailyRuntimeRequestError('Daily progression token does not match its puzzle.');
    }
    if (claims.strikeCount >= maxStrikes) {
      throw new DailyRuntimeRequestError('Progression strike count exceeds the configured limit.');
    }
    if (claims.completed) {
      throw new DailyRuntimeRequestError('This Daily progression token is already complete.');
    }
    const puzzle = await createCanonicalPuzzle(claims.puzzleDate);
    if (puzzle.id !== claims.puzzleId || puzzle.puzzleDate !== claims.puzzleDate) {
      throw new DailyRuntimeRequestError('Daily progression token does not match its puzzle.');
    }
    return { claims, puzzle, pitch: requirePitch(puzzle, claims.pitchNumber) };
  }

  function createHintBundle(authorized: AuthorizedProgression): DailyHintBundle {
    const hints = authorized.puzzle.hintConfig.map((hintSlot) => {
      const hintValue = authorized.pitch.hints[hintSlot.hintType];
      if (hintValue === undefined) {
        throw new DailyRuntimeRequestError(
          `Hint ${hintSlot.hintType} is unavailable for pitch ${authorized.claims.pitchNumber}.`,
        );
      }
      return {
        slot: hintSlot.slot,
        hintType: hintSlot.hintType,
        hintLabel: hintSlot.displayLabel,
        hintValue,
      };
    });
    const checkpoints = signHintCheckpoints(hints, authorized.claims, progressionTokens);
    return {
      pitchNumber: authorized.pitch.pitchNumber,
      revealedCount: authorized.claims.revealCount,
      hints,
      checkpoints,
    };
  }

  /**
   * The on-demand transport never releases future hint values or pre-signed
   * reveal checkpoints. The legacy transport remains untouched for existing
   * clients until an independently reviewed migration to the secure protocol.
   */
  function projectHintBundle(bundle: DailyHintBundle): DailyHintBundle {
    return hintTransport === 'legacy-bundle'
      ? bundle
      : {
          pitchNumber: bundle.pitchNumber,
          revealedCount: bundle.revealedCount,
          hints: bundle.hints.filter(hint => hint.slot <= bundle.revealedCount),
          checkpoints: [],
        };
  }

  return {
    async getPublicPuzzle(date) {
      return toPublicPuzzle(await createCanonicalPuzzle(date));
    },

    async getBootstrap(
      date,
      rulesetVersion: DailyBootstrapRulesetVersion = CURRENT_DAILY_RULESET_VERSION,
    ) {
      if (expectedPuzzleId !== undefined && rulesetVersion !== POINTS_V4_DAILY_RULESET_VERSION) {
        throw new DailyRuntimeRequestError('Unsupported official edition ruleset.');
      }
      const puzzle = await createCanonicalPuzzle(date);
      const firstPitch = puzzle.pitches[0];
      if (firstPitch === undefined) {
        throw new DailyRuntimeRequestError(`Daily puzzle ${puzzle.id} has no pitches.`);
      }
      const claims: DailyProgressionClaims = {
        version: 1,
        rulesetVersion,
        puzzleId: puzzle.id,
        puzzleDate: puzzle.puzzleDate,
        pitchNumber: firstPitch.pitchNumber,
        revealCount: 0,
        strikeCount: 0,
        outCount: 0,
        completed: false,
      };
      return {
        rulesetVersion,
        ...(rulesetVersion === POINTS_V4_DAILY_RULESET_VERSION && puzzle.originalPrimarySealed === true
          ? { originalPrimarySealed: true as const } : {}),
        puzzle: toPublicPuzzle(puzzle),
        progressionToken: progressionTokens.sign(claims),
        hintBundle: projectHintBundle(createHintBundle({ claims, puzzle, pitch: firstPitch })),
      };
    },

    async getHintBundle(progressionToken) {
      const authorized = await requireAuthorizedProgression(progressionToken);
      return { hintBundle: projectHintBundle(createHintBundle(authorized)) };
    },

    async revealHint(progressionToken) {
      const authorized = await requireAuthorizedProgression(progressionToken);
      const bundle = createHintBundle(authorized);
      const hint = bundle.hints[authorized.claims.revealCount];
      const checkpoint = bundle.checkpoints.find(
        candidate => candidate.revealedCount === authorized.claims.revealCount + 1,
      );
      if (hint === undefined || checkpoint === undefined) {
        throw new DailyRuntimeRequestError(
          `No additional hint exists for pitch ${authorized.claims.pitchNumber}.`,
        );
      }
      return {
        hint: { hintType: hint.hintType, hintLabel: hint.hintLabel, hintValue: hint.hintValue },
        progressionToken: checkpoint.progressionToken,
      };
    },

    async resolveAtBat(request) {
      const authorized = await requireAuthorizedProgression(request.progressionToken);
      const submittedPlayerId = resolveSubmittedPlayerId(request, resolveLegacyPlayerId);
      const isCorrect = submittedPlayerId === authorized.pitch.player.playerId;
      const result = request.giveUp === true
        ? {
            kind: 'strikeout' as const,
            revealedCount: authorized.claims.revealCount,
            strikeCount: maxStrikes,
            outcome: 'K' as const,
            source: 'strikeout' as const,
          }
        : getGuessOutcome({
            isCorrect,
            revealCount: authorized.claims.revealCount,
            strikeCount: authorized.claims.strikeCount,
            maxStrikes,
          });
      const isTerminal = result.kind === 'correct' || result.kind === 'strikeout';
      const successorClaims = createSuccessorClaims(authorized, result);
      const progressionToken = progressionTokens.sign(successorClaims);
      const successorBundle = successorClaims.completed
        ? null
        : createHintBundle({
            claims: successorClaims,
            puzzle: authorized.puzzle,
            pitch: requirePitch(authorized.puzzle, successorClaims.pitchNumber),
          });
      return {
        result,
        reveal: isTerminal
          ? createCanonicalRevealViewModel(getCanonicalReveal(authorized.pitch.player.playerId))
          : null,
        progressionToken,
        hintBundle: successorBundle === null ? null : projectHintBundle(successorBundle),
      };
    },
  };
}

export function toPublicPuzzle(puzzle: DailyPuzzle): DailyPublicPuzzle {
  return {
    id: puzzle.id,
    puzzleNumber: puzzle.puzzleNumber,
    puzzleDate: puzzle.puzzleDate,
    status: puzzle.status,
    hintConfig: puzzle.hintConfig,
    statsHintConfig: puzzle.statsHintConfig,
    pitches: puzzle.pitches.map(pitch => ({
      pitchNumber: pitch.pitchNumber,
      initials: pitch.player.initials,
    })),
  };
}

function createSuccessorClaims(
  authorized: AuthorizedProgression,
  result: DailyGuessResult,
): DailyProgressionClaims {
  if (result.kind === 'incorrect') {
    return { ...authorized.claims, strikeCount: result.strikeCount as 1 | 2 };
  }
  const nextOutCount = result.kind === 'strikeout'
    ? incrementOutCount(authorized.claims.outCount)
    : authorized.claims.outCount;
  const currentPitchIndex = authorized.puzzle.pitches.findIndex(
    candidate => candidate.pitchNumber === authorized.claims.pitchNumber,
  );
  if (currentPitchIndex < 0) {
    throw new DailyRuntimeRequestError(
      `Unknown pitch ${authorized.claims.pitchNumber} for ${authorized.puzzle.puzzleDate}.`,
    );
  }
  const atBatsCompleted = currentPitchIndex + 1;
  const completed = isDailyGameComplete(
    authorized.claims.rulesetVersion,
    atBatsCompleted,
    authorized.puzzle.pitches.length,
    nextOutCount,
  );
  const nextPitch = authorized.puzzle.pitches[currentPitchIndex + 1];
  if (!completed && nextPitch === undefined) {
    throw new DailyRuntimeRequestError(
      `Daily progression could not advance after pitch ${authorized.claims.pitchNumber}.`,
    );
  }
  return {
    version: 1,
    rulesetVersion: authorized.claims.rulesetVersion,
    puzzleId: authorized.claims.puzzleId,
    puzzleDate: authorized.claims.puzzleDate,
    pitchNumber: completed ? authorized.claims.pitchNumber : nextPitch!.pitchNumber,
    revealCount: 0,
    strikeCount: 0,
    outCount: nextOutCount,
    completed,
  };
}

function requirePitch(puzzle: DailyPuzzle, pitchNumber: number): DailyPuzzle['pitches'][number] {
  const pitch = puzzle.pitches.find(candidate => candidate.pitchNumber === pitchNumber);
  if (pitch === undefined) {
    throw new DailyRuntimeRequestError(`Unknown pitch ${pitchNumber} for ${puzzle.puzzleDate}.`);
  }
  return pitch;
}

function resolveSubmittedPlayerId(
  request: DailyResolutionRequest,
  resolveLegacyPlayerId: (playerId: string) => string,
): string | null {
  if (request.giveUp === true) return null;
  const submittedPlayerId = request.submittedPlayerId?.trim();
  if (!submittedPlayerId) {
    throw new DailyRuntimeRequestError('submittedPlayerId is required for a guess.');
  }
  if (isCanonicalPlayerIdFormat(submittedPlayerId)) return submittedPlayerId;
  try {
    return resolveLegacyPlayerId(submittedPlayerId);
  } catch {
    throw new DailyRuntimeRequestError('submittedPlayerId does not resolve to a canonical player.');
  }
}

function requireConfiguredRuntime(runtime: CanonicalRuntimeAccessor | undefined): CanonicalRuntimeAccessor {
  if (runtime === undefined) {
    throw new DailyRuntimeRequestError('Canonical runtime capability is unavailable.');
  }
  return runtime;
}

function incrementOutCount(
  value: DailyProgressionClaims['outCount'],
): DailyProgressionClaims['outCount'] {
  return Math.min(value + 1, 3) as DailyProgressionClaims['outCount'];
}

/** Only sign slots following the verified, active batter's durable depth. */
export function signHintCheckpoints(hints: DailyHintBundle['hints'],
  claims: DailyProgressionClaims, progressionTokens: DailyProgressionTokenCodec) {
  return hints
      .filter(hint => hint.slot > claims.revealCount)
      .map(hint => ({
        revealedCount: hint.slot as DailyRevealCount,
        progressionToken: progressionTokens.sign({
          ...claims,
          revealCount: hint.slot as DailyProgressionClaims['revealCount'],
        }),
      }));
}
