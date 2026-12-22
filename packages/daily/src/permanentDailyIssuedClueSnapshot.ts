import type { HintConfigSlot, HintType } from '@initial-baseball/shared';
import { DAILY_AT_BAT_COUNT } from './dailyConstants';
import { DAILY_FIVE_AT_BAT_COUNT, isValidLineupLength } from './lineupLengthPolicy';

export const PERMANENT_DAILY_ISSUED_CLUE_SNAPSHOT_SCHEMA_VERSION = 1 as const;

const DAILY_HINT_COUNT = 4;
const SUPPORTED_HINT_TYPES: ReadonlySet<HintType> = new Set([
  'main_decade',
  'teams',
  'position',
  'stats',
]);

export type PermanentDailyIssuedHintLayoutSlot = {
  readonly slot: HintConfigSlot['slot'];
  readonly hintType: HintType;
  readonly displayLabel: string;
};

export type PermanentDailyIssuedPitchClueSnapshot = {
  readonly pitchNumber: number;
  readonly canonicalPlayerId: string;
  readonly initials: string;
  readonly hintValues: readonly string[];
};

export type PermanentDailyIssuedClueSnapshotInput = {
  readonly hintLayout: readonly PermanentDailyIssuedHintLayoutSlot[];
  readonly pitches: readonly PermanentDailyIssuedPitchClueSnapshot[];
};

export type PermanentDailyIssuedClueSnapshot = {
  readonly schemaVersion: typeof PERMANENT_DAILY_ISSUED_CLUE_SNAPSHOT_SCHEMA_VERSION;
  readonly hintLayout: readonly PermanentDailyIssuedHintLayoutSlot[];
  readonly pitches: readonly PermanentDailyIssuedPitchClueSnapshot[];
};

/**
 * Portable immutable public-clue snapshot for one permanent Daily.
 *
 * It freezes what the player can see before resolution: the shared four-slot
 * hint layout, each pitch's public initials, and each pitch's four issued hint
 * values. It deliberately does not store outcomes or point values so archive
 * plays can use the ruleset selected when that play starts.
 */
type DailyClueSnapshotLengthPolicy = 'legacy-daily-nine' | 'future-daily-five' | 'future-custom-lineup';

export function createPermanentDailyIssuedClueSnapshot(
  input: PermanentDailyIssuedClueSnapshotInput,
): PermanentDailyIssuedClueSnapshot {
  return createSnapshotForPolicy(input, 'legacy-daily-nine');
}

/**
 * Staged future five-player snapshot constructor for issued Daily schema v3.
 * The inner snapshot schema remains v1; no issuing path is activated here.
 */
export function createPermanentDailyFiveIssuedClueSnapshot(
  input: PermanentDailyIssuedClueSnapshotInput,
): PermanentDailyIssuedClueSnapshot {
  return createSnapshotForPolicy(input, 'future-daily-five');
}

/** Portable 1–10 Custom v2 clue validation; does not issue or expose answers. */
export function createCustomLineupIssuedClueSnapshot(
  input: PermanentDailyIssuedClueSnapshotInput,
): PermanentDailyIssuedClueSnapshot {
  return createSnapshotForPolicy(input, 'future-custom-lineup');
}

export function cloneCustomLineupIssuedClueSnapshot(
  snapshot: PermanentDailyIssuedClueSnapshot,
): PermanentDailyIssuedClueSnapshot {
  return cloneSnapshotForPolicy(snapshot, 'future-custom-lineup');
}

export function clonePermanentDailyIssuedClueSnapshot(
  snapshot: PermanentDailyIssuedClueSnapshot,
): PermanentDailyIssuedClueSnapshot {
  return cloneSnapshotForPolicy(snapshot, 'legacy-daily-nine');
}

export function clonePermanentDailyFiveIssuedClueSnapshot(
  snapshot: PermanentDailyIssuedClueSnapshot,
): PermanentDailyIssuedClueSnapshot {
  return cloneSnapshotForPolicy(snapshot, 'future-daily-five');
}

function cloneSnapshotForPolicy(
  snapshot: PermanentDailyIssuedClueSnapshot,
  policy: DailyClueSnapshotLengthPolicy,
): PermanentDailyIssuedClueSnapshot {
  if (snapshot.schemaVersion !== PERMANENT_DAILY_ISSUED_CLUE_SNAPSHOT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported permanent Daily clue snapshot schema version: ${String(snapshot.schemaVersion)}.`,
    );
  }

  return createSnapshotForPolicy({
    hintLayout: snapshot.hintLayout,
    pitches: snapshot.pitches,
  }, policy);
}

function createSnapshotForPolicy(
  input: PermanentDailyIssuedClueSnapshotInput,
  policy: DailyClueSnapshotLengthPolicy,
): PermanentDailyIssuedClueSnapshot {
  validateHintLayout(input.hintLayout, policy);
  validatePitches(input.pitches, policy);

  return {
    schemaVersion: PERMANENT_DAILY_ISSUED_CLUE_SNAPSHOT_SCHEMA_VERSION,
    hintLayout: input.hintLayout.map((slot) => ({ ...slot })),
    pitches: clonePitches(input.pitches),
  };
}

function validateHintLayout(
  hintLayout: readonly PermanentDailyIssuedHintLayoutSlot[],
  policy: DailyClueSnapshotLengthPolicy,
): void {
  if (hintLayout.length !== DAILY_HINT_COUNT) {
    throw new Error(
      `Permanent Daily clue snapshot must contain exactly ${DAILY_HINT_COUNT} hint-layout slots.`,
    );
  }

  // Array.forEach skips holes. Reject sparse arrays before cloning/freeze.
  for (let index = 0; index < hintLayout.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(hintLayout, index) || !hintLayout[index]) {
      throw new Error(`Permanent Daily clue snapshot hint ${index + 1} layout slot is required.`);
    }
  }

  const seenTypes = new Set<HintType>();
  hintLayout.forEach((hint, index) => {
    const expectedSlot = index + 1;
    if (hint.slot !== expectedSlot) {
      throw new Error(
        `Permanent Daily clue snapshot requires hint slots 1 through ${DAILY_HINT_COUNT}; expected ${expectedSlot} but received ${String(hint.slot)}.`,
      );
    }
    if (!SUPPORTED_HINT_TYPES.has(hint.hintType)
      && !(policy === 'future-custom-lineup' && hint.hintType === 'debut_year')) {
      throw new Error(
        `Permanent Daily clue snapshot has unsupported hint type: ${String(hint.hintType)}.`,
      );
    }
    if (seenTypes.has(hint.hintType)) {
      throw new Error(
        `Permanent Daily clue snapshot repeats hint type: ${hint.hintType}.`,
      );
    }
    seenTypes.add(hint.hintType);
    requireNonEmpty(hint.displayLabel, `hint ${hint.slot} display label`);
  });
}

function validatePitches(
  pitches: readonly PermanentDailyIssuedPitchClueSnapshot[],
  policy: DailyClueSnapshotLengthPolicy,
): void {
  const atBatCount = policy === 'legacy-daily-nine'
    ? DAILY_AT_BAT_COUNT
    : policy === 'future-daily-five'
      ? DAILY_FIVE_AT_BAT_COUNT
      : pitches.length;
  if (!isValidLineupLength(policy, pitches.length)) {
    if (policy === 'future-custom-lineup') {
      throw new Error('Custom Lineup clue snapshot requires 1 through 10 pitches.');
    }
    throw new Error(
      `Permanent Daily clue snapshot must contain exactly ${atBatCount} pitches.`,
    );
  }

  for (let index = 0; index < pitches.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(pitches, index) || !pitches[index]) {
      throw new Error(`Permanent Daily clue snapshot pitch ${index + 1} is required.`);
    }
  }

  const seenPlayerIds = new Set<string>();
  pitches.forEach((pitch, index) => {
    const expectedPitchNumber = index + 1;
    if (pitch.pitchNumber !== expectedPitchNumber) {
      throw new Error(
        `Permanent Daily clue snapshot requires exact pitch order 1 through ${atBatCount}; expected ${expectedPitchNumber} but received ${String(pitch.pitchNumber)}.`,
      );
    }

    requireNonEmpty(pitch.canonicalPlayerId, 'canonical player ID');
    if (seenPlayerIds.has(pitch.canonicalPlayerId)) {
      throw new Error(
        `Duplicate permanent Daily clue snapshot player: ${pitch.canonicalPlayerId}.`,
      );
    }
    seenPlayerIds.add(pitch.canonicalPlayerId);

    requireNonEmpty(pitch.initials, `pitch ${pitch.pitchNumber} initials`);

    if (pitch.hintValues.length !== DAILY_HINT_COUNT) {
      throw new Error(
        `Permanent Daily clue snapshot pitch ${pitch.pitchNumber} must contain exactly ${DAILY_HINT_COUNT} hint values.`,
      );
    }
    for (let hintIndex = 0; hintIndex < pitch.hintValues.length; hintIndex++) {
      if (!Object.prototype.hasOwnProperty.call(pitch.hintValues, hintIndex)) {
        throw new Error(`Permanent Daily clue snapshot pitch ${pitch.pitchNumber} hint ${hintIndex + 1} value is required.`);
      }
    }
    pitch.hintValues.forEach((value, hintIndex) => {
      requireNonEmpty(
        value,
        `pitch ${pitch.pitchNumber} hint ${hintIndex + 1} value`,
      );
    });
  });
}

function requireNonEmpty(value: string, field: string): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Permanent Daily clue snapshot ${field} is required.`);
  }
}

function clonePitches(
  pitches: readonly PermanentDailyIssuedPitchClueSnapshot[],
): PermanentDailyIssuedPitchClueSnapshot[] {
  return pitches.map((pitch) => ({
    pitchNumber: pitch.pitchNumber,
    canonicalPlayerId: pitch.canonicalPlayerId,
    initials: pitch.initials,
    hintValues: [...pitch.hintValues],
  }));
}
