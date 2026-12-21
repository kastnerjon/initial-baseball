import { DEFAULT_DAILY_HINT_CONFIG, type HintType } from '@initial-baseball/shared';

/** New account issuance only. Persist the labels and values in the issued snapshot. */
export function validCreationLength(n: number) {
  return Number.isInteger(n) && n >= 3 && n <= 9;
}

export const CUSTOM_LINEUP_HINT_OPTIONS: readonly { hintType: HintType; displayLabel: string }[] = [
  ...DEFAULT_DAILY_HINT_CONFIG,
  { hintType: 'debut_year', displayLabel: 'First MLB season' },
];
export const DEFAULT_CUSTOM_LINEUP_HINTS: readonly HintType[] = DEFAULT_DAILY_HINT_CONFIG.map(hint => hint.hintType);
const hintTypes: ReadonlySet<unknown> = new Set(CUSTOM_LINEUP_HINT_OPTIONS.map(hint => hint.hintType));

export function isCustomLineupHintType(value: unknown): value is HintType {
  return hintTypes.has(value);
}

export function readCustomLineupHints(input: Record<string, unknown>): readonly HintType[] | null {
  if (Object.hasOwn(input, 'hintTypes')) {
    const hints = input.hintTypes;
    if (Object.hasOwn(input, 'hintOrder') || !Array.isArray(hints)
      || hints.length !== DEFAULT_CUSTOM_LINEUP_HINTS.length || new Set(hints).size !== hints.length) return null;
    const ordered: unknown[] = [...hints];
    return ordered.every(isCustomLineupHintType) ? ordered : null;
  }
  if (!Object.hasOwn(input, 'hintOrder') || input.hintOrder === 'standard') return DEFAULT_CUSTOM_LINEUP_HINTS;
  if (input.hintOrder === 'position-first') return ['position', 'main_decade', 'teams', 'stats'];
  return null;
}

export function usesDefaultCustomLineupHints(hints: readonly HintType[]): boolean {
  return hints.length === DEFAULT_CUSTOM_LINEUP_HINTS.length
    && hints.every((hint, index) => hint === DEFAULT_CUSTOM_LINEUP_HINTS[index]);
}
