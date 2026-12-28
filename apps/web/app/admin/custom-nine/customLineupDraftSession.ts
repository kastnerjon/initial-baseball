import { readCustomLineupHints, usesDefaultCustomLineupHints } from '../../customCreationRules';
import type { CustomLineupStrikeLimit } from '@initial-baseball/daily';
import type { HintType } from '@initial-baseball/shared';
import type { CustomLineupSlots } from './customNineCreatorSelection';

export const CUSTOM_LINEUP_DRAFT_KEY = 'initial-baseball-custom-creator-draft-v1';
export type CustomLineupDraft = Readonly<{ title: string; slots: CustomLineupSlots; strikeLimit: CustomLineupStrikeLimit; hintTypes?: readonly HintType[]; unlisted?: true }>;

/** Only persist opt-outs. A missing marker defaults the editor to Public but cannot itself publish. */
export function withDraftVisibility(draft: CustomLineupDraft, isPublic: boolean): CustomLineupDraft {
  const { unlisted: _unlisted, ...content } = draft;
  return isPublic ? content : { ...content, unlisted: true };
}

/** The web tsconfig deliberately avoids ambient DOM storage globals. */
export function creatorDraftStorage() {
  return (globalThis as unknown as { sessionStorage?: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  } }).sessionStorage;
}

/** Browser session-only draft. Never persists hints, owner codes, answers for unselected players, or credentials. */
export function parseCustomLineupDraft(value: unknown): CustomLineupDraft | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const draft = value as Record<string, unknown>;
  if (Object.keys(draft).some(key => key !== 'title' && key !== 'slots' && key !== 'strikeLimit'
      && key !== 'hintOrder' && key !== 'hintTypes' && key !== 'unlisted')
    || (Object.hasOwn(draft, 'unlisted') && draft.unlisted !== true)
    || !Object.hasOwn(draft, 'title') || !Object.hasOwn(draft, 'slots')
    || typeof draft.title !== 'string'
    || draft.title.length > 100 || !Array.isArray(draft.slots)
    || draft.slots.length < 1 || draft.slots.length > 10) return null;
  // Missing is a pre-setting draft; explicit NULL is invalid.
  const strikeLimit = Object.hasOwn(draft, 'strikeLimit') ? draft.strikeLimit : 3;
  if (strikeLimit !== 1 && strikeLimit !== 2 && strikeLimit !== 3) return null;
  const slots: CustomLineupSlots[number][] = [];
  const ids = new Set<string>();
  for (const entry of draft.slots) {
    if (entry === null) {
      slots.push(null);
      continue;
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const player = entry as Record<string, unknown>;
    if (Object.keys(player).length !== 3
      || typeof player.playerId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(player.playerId)
      || typeof player.displayName !== 'string' || player.displayName.length > 150
      || !player.displayName.trim()
      || typeof player.label !== 'string' || player.label.length > 200 || !player.label.trim()
      || ids.has(player.playerId)) return null;
    ids.add(player.playerId);
    slots.push({
      playerId: player.playerId, displayName: player.displayName, label: player.label,
    });
  }
  const hints = readCustomLineupHints(draft);
  if (hints === null) return null;
  return { title: draft.title, slots, strikeLimit,
    ...(usesDefaultCustomLineupHints(hints) ? {} : { hintTypes: hints }),
    ...(draft.unlisted === true ? { unlisted: true as const } : {}) };
}

/** Project existing tab-local draft metadata, not account-owned storage. */
export function readCustomLineupDraftSummary(raw: string | null): { title: string; selected: number; slots: number } | null {
  if (!raw || raw.length > 6000) return null;
  try {
    const draft = parseCustomLineupDraft(JSON.parse(raw));
    if (!draft) return null;
    const selected = draft.slots.filter(Boolean).length;
    if (!draft.title.trim() && selected === 0) return null;
    return { title: draft.title.trim() || 'Untitled lineup', selected, slots: draft.slots.length };
  } catch { return null; }
}
