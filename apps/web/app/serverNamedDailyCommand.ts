import 'server-only';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getCanonicalDailyPlayer } from './canonicalDailyPlayerLookup';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { prepareServerOfficialDailyPublication } from './materializePermanentDailyIssuedClueSnapshot';
import {
  createOfficialDailyEditorialDraft, parseOfficialDailyDraftInput,
  readOfficialDailyEditorialDraftPreview, replaceOfficialDailyEditorialDraftRoster,
  scheduleOfficialDailyEditorialDraft, type OfficialDailyDraftPreview,
} from './serverOfficialDailyEditorialDrafts';
import { issuePrivateOfficialDaily } from './serverOfficialDailyIssuance';

type Action = 'create' | 'revise' | 'schedule' | 'issue';
const actor = 'chatops:assistant';
const invalid = () => new Error('Named Daily review could not be verified');

function object(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}

function hasOnly(value: Record<string, unknown>, keys: string[]) {
  if (Object.keys(value).some(key => !keys.includes(key))) throw invalid();
}

function previewRevision(options: Record<string, unknown>, current: OfficialDailyDraftPreview, now: Date) {
  const parsed = parseOfficialDailyDraftInput({
    puzzleDate: current.puzzleDate, editionKey: current.editionKey,
    editionNumber: current.editionNumber, title: options.title === undefined ? current.title : options.title,
    canonicalPlayerIds: options.canonicalPlayerIds === undefined
      ? current.selections.map(({ canonicalPlayerId }) => canonicalPlayerId) : options.canonicalPlayerIds,
  }, now);
  return { title: parsed.title, selections: previewRoster(parsed, current.occurrenceId) };
}

function previewRoster(input: ReturnType<typeof parseOfficialDailyDraftInput>, occurrenceId: string) {
  prepareServerOfficialDailyPublication({
    occurrenceId, editionKey: input.editionKey, editionNumber: input.editionNumber, title: input.title,
    editorial: {
      puzzleDate: input.puzzleDate, puzzleNumber: input.puzzleNumber, selections: input.selections,
      status: 'scheduled',
    },
  });
  return input.selections.map(({ slot, canonicalPlayerId }) => ({
    slot, canonicalPlayerId, displayName: getCanonicalDailyPlayer(canonicalPlayerId)?.displayName ?? null,
  }));
}

const stable = ({ selections, canSchedule: _canSchedule, ...identity }: OfficialDailyDraftPreview) => ({
  ...identity, selections: selections.map(({ slot, canonicalPlayerId }) => ({ slot, canonicalPlayerId })),
});

async function review(db: SupabaseClient, action: Action, options: Record<string, unknown>, now: Date) {
  if (action === 'create') {
    const input = parseOfficialDailyDraftInput(options, now);
    return { action, ...input, selections: previewRoster(input, randomUUID()) };
  }
  hasOnly(options, action === 'revise'
    ? ['occurrenceId', 'expectedRevision', 'canonicalPlayerIds', 'title'] : ['occurrenceId', 'expectedRevision']);
  if (typeof options.occurrenceId !== 'string') throw invalid();
  const current = await readOfficialDailyEditorialDraftPreview(db, options.occurrenceId, now);
  if (options.expectedRevision !== current.revision || current.puzzleDate <= getPacificDailyDateString(now)
    || current.status === 'issued'
    || (action === 'schedule' && (current.status !== 'draft' || !current.canSchedule))
    || (action === 'issue' && current.status !== 'scheduled')) throw invalid();
  return { action, current, ...(action === 'revise' ? previewRevision(options, current, now) : {}) };
}

async function apply(db: SupabaseClient, action: Action, options: Record<string, unknown>,
  approved: Record<string, unknown>, now: Date) {
  if (approved.action !== action) throw invalid();
  if (action === 'create') {
    if (!isDeepStrictEqual(await review(db, action, options, now), approved)) throw invalid();
    return createOfficialDailyEditorialDraft(db, options, actor, now);
  }
  const before = approved.current as OfficialDailyDraftPreview;
  if (!before || before.status === 'issued'
    || (action === 'schedule' && (before.status !== 'draft' || !before.canSchedule))
    || (action === 'issue' && before.status !== 'scheduled')
    || options.occurrenceId !== before.occurrenceId || options.expectedRevision !== before.revision) throw invalid();
  const current = await readOfficialDailyEditorialDraftPreview(db, before.occurrenceId, now);
  const original = isDeepStrictEqual(stable(current), stable(before));
  if (action === 'revise') {
    const change = previewRevision(options, before, now);
    if (change.title !== approved.title || !isDeepStrictEqual(change.selections, approved.selections)) throw invalid();
    const saved = { ...before, ...change, revision: before.revision + 1, status: 'draft' as const };
    if (isDeepStrictEqual(stable(current), stable(saved))) {
      return { status: 'existing', occurrenceId: current.occurrenceId, revision: current.revision };
    }
    if (!original) throw invalid();
    return replaceOfficialDailyEditorialDraftRoster(db, before.occurrenceId, before.revision,
      change.selections.map(({ canonicalPlayerId }) => canonicalPlayerId), actor, now, undefined,
      before.status, change.title === before.title ? undefined : change.title);
  }
  if (action === 'schedule') {
    const scheduled = { ...before, revision: before.revision + 1, status: 'scheduled' as const };
    if (!original && !isDeepStrictEqual(stable(current), stable(scheduled))) throw invalid();
    return scheduleOfficialDailyEditorialDraft(db, before.occurrenceId, before.revision, actor, now);
  }
  if (!original && !isDeepStrictEqual(stable(current), stable({ ...before, status: 'issued' }))) throw invalid();
  if (current.status !== 'issued' && current.puzzleDate <= getPacificDailyDateString(now)) throw invalid();
  return issuePrivateOfficialDaily(db, before.occurrenceId, before.revision);
}

export async function processNamedDailyCommand(db: SupabaseClient, ticket: string, issuanceEnabled: boolean) {
  const claim = await db.rpc('claim_named_daily_command', { p_ticket: ticket });
  if (claim.error) throw invalid();
  if (!claim.data) return false;
  let nextReview: unknown = null;
  let result: unknown = null;
  try {
    const { namedAction, ...options } = object(claim.data.requested);
    if (namedAction !== 'create' && namedAction !== 'revise' && namedAction !== 'schedule' && namedAction !== 'issue') throw invalid();
    const now = new Date();
    if (claim.data.reviewed === null) nextReview = await review(db, namedAction, options, now);
    else {
      if (namedAction === 'issue' && !issuanceEnabled) throw invalid();
      result = await apply(db, namedAction, options, object(claim.data.reviewed), now);
    }
  } catch {
    // Report failures only in private operator state.
  }
  try {
    await db.rpc('finish_named_daily_command', {
      p_lease: claim.data.lease, p_review: nextReview, p_result: result,
    });
  } catch {
    // Keep the named ticket isolated from legacy handlers even if readback fails.
  }
  return true;
}
