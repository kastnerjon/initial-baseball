import 'server-only';
import {
  createCustomLineupIssuedClueSnapshot,
  prepareOfficialDailyPublication,
  type OfficialDailyPublicationInput,
  createPermanentDailyIssuedClueSnapshot,
  type PermanentDailyIssuedClueSnapshot,
} from '@initial-baseball/daily';
import {
  DEFAULT_DAILY_HINT_CONFIG,
  type DailyPuzzle,
  type HintType,
  type Player,
} from '@initial-baseball/shared';
import { getCanonicalDailyPlayer } from './canonicalDailyPlayerLookup';
import { CUSTOM_LINEUP_HINT_OPTIONS, DEFAULT_CUSTOM_LINEUP_HINTS } from './customCreationRules';
import { createDailyPuzzlePitch } from './dailyPuzzleAdapters';
import { getCanonicalRuntime } from './serverCanonicalData';

export type IssuedDailyCluePlayerResolver = (
  canonicalPlayerId: string,
) => Player | null;

export type PermanentDailyCluePlayerResolver = IssuedDailyCluePlayerResolver;

export type DailyPitchFactory = (
  pitchNumber: number,
  player: Player,
  puzzleDate?: string,
) => DailyPuzzle['pitches'][number];

/**
 * Freeze the public clue values produced by the same lookup, pitch adapter,
 * and default hint layout used by current Daily gameplay.
 */
export function materializePermanentDailyIssuedClueSnapshot(
  orderedCanonicalPlayerIds: readonly string[],
  resolvePlayer: IssuedDailyCluePlayerResolver = getCanonicalDailyPlayer,
  createPitch: DailyPitchFactory = createDailyPuzzlePitch,
): PermanentDailyIssuedClueSnapshot {
  return materializeIssuedDailyClueSnapshot(
    orderedCanonicalPlayerIds,
    'Permanent Daily',
    undefined,
    resolvePlayer,
    createPitch,
  );
}

export function materializeArchiveBetaDailyIssuedClueSnapshot(
  orderedCanonicalPlayerIds: readonly string[],
  puzzleDate: string,
  resolvePlayer: IssuedDailyCluePlayerResolver = getCanonicalDailyPlayer,
  createPitch: DailyPitchFactory = createDailyPuzzlePitch,
): PermanentDailyIssuedClueSnapshot {
  return materializeIssuedDailyClueSnapshot(
    orderedCanonicalPlayerIds,
    'Archive beta Daily',
    puzzleDate,
    resolvePlayer,
    createPitch,
  );
}

/** Prepare the scheduled edition with the canonical hints valid on its game date. */
export function prepareServerOfficialDailyPublication(input: OfficialDailyPublicationInput) {
  try {
    return prepareOfficialDailyPublication(input, (ids, date) =>
      materializeIssuedDailyClueSnapshot(ids, 'Official Daily', date, getCanonicalDailyPlayer, createDailyPuzzlePitch));
  } catch {
    // Lower-level diagnostics may contain a future answer ID.
    throw new Error('Unable to prepare this official Daily edition. Check its metadata, selections and clues.');
  }
}

/** Private v2 issuance uses the same canonical lookup and default Daily hint values. */
export function materializeCustomLineupV2IssuedClueSnapshot(
  orderedCanonicalPlayerIds: readonly string[],
  resolvePlayer: IssuedDailyCluePlayerResolver = getCanonicalDailyPlayer,
  createPitch: DailyPitchFactory = createDailyPuzzlePitch,
  hintTypes: readonly HintType[] = DEFAULT_CUSTOM_LINEUP_HINTS,
  firstSeason: (id: string) => number | undefined = id => getCanonicalRuntime().getPlayer(id)?.firstSeason,
): PermanentDailyIssuedClueSnapshot {
  const hintLayout = DEFAULT_DAILY_HINT_CONFIG.map(({ slot }, index) => {
    const hint = CUSTOM_LINEUP_HINT_OPTIONS.find(option => option.hintType === hintTypes[index]);
    if (!hint) throw new Error('Unsupported Custom Lineup hint.');
    return { slot, hintType: hint.hintType, displayLabel: hint.displayLabel };
  });
  return materializeIssuedDailyClueSnapshot(
    orderedCanonicalPlayerIds, 'Custom Lineup', undefined, resolvePlayer, createPitch, hintLayout, firstSeason,
  );
}

function materializeIssuedDailyClueSnapshot(
  orderedCanonicalPlayerIds: readonly string[],
  seriesLabel: 'Official Daily' | 'Permanent Daily' | 'Archive beta Daily' | 'Custom Lineup',
  puzzleDate: string | undefined,
  resolvePlayer: IssuedDailyCluePlayerResolver,
  createPitch: DailyPitchFactory,
  layout: PermanentDailyIssuedClueSnapshot['hintLayout'] = DEFAULT_DAILY_HINT_CONFIG,
  firstSeason?: (id: string) => number | undefined,
): PermanentDailyIssuedClueSnapshot {
  const hintLayout = layout.map(({ slot, hintType, displayLabel }) => ({
    slot,
    hintType,
    displayLabel,
  }));

  const pitches = orderedCanonicalPlayerIds.map((canonicalPlayerId, index) => {
    const pitchNumber = index + 1;
    const player = resolvePlayer(canonicalPlayerId);
    if (player === null) {
      throw new Error(
        `${seriesLabel} clue issuance cannot resolve gameplay-ready canonical player ${canonicalPlayerId}.`,
      );
    }

    // Match the public editorial-puzzle composition: canonical identity is
    // authoritative even when the resolved display record carries a legacy ID.
    const pitch = createPitch(pitchNumber, player, puzzleDate);
    const initials = pitch.player.initials;
    if (typeof initials !== 'string' || initials.trim().length === 0) {
      throw new Error(
        `${seriesLabel} clue issuance has no public initials for pitch ${pitchNumber} (${canonicalPlayerId}).`,
      );
    }

    const hintValues = hintLayout.map(({ hintType }) => {
      if (hintType === 'debut_year') {
        const year = firstSeason?.(canonicalPlayerId);
        if (year === undefined || !Number.isInteger(year) || year < 1800 || year > 2199) {
          throw new Error('Custom Lineup first-season clue is unavailable.');
        }
        return String(year);
      }
      const value = pitch.hints[hintType];
      if (typeof value !== 'string' || value.trim().length === 0) {
        throw new Error(
          `${seriesLabel} clue issuance has no public ${hintType} hint for pitch ${pitchNumber} (${canonicalPlayerId}).`,
        );
      }
      return value;
    });

    return {
      pitchNumber,
      canonicalPlayerId,
      initials,
      hintValues,
    };
  });

  return seriesLabel === 'Custom Lineup'
    ? createCustomLineupIssuedClueSnapshot({ hintLayout, pitches })
    : createPermanentDailyIssuedClueSnapshot({ hintLayout, pitches });
}
