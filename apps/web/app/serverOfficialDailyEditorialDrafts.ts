import 'server-only';
import {
  getDailyPuzzleNumber, validateDailyEditorialSelectionsForContract,
  type DailyEditorialSelection, type OfficialDailyPublicationInput,
} from '@initial-baseball/daily';
import { parseCustomLineupTitle } from '@initial-baseball/shared';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { getCanonicalDailyPlayer } from './canonicalDailyPlayerLookup';
import { prepareServerOfficialDailyPublication } from './materializePermanentDailyIssuedClueSnapshot';

const TABLE = 'official_daily_editorial_drafts';
const COLUMNS = 'occurrence_id,puzzle_date,puzzle_number,edition_key,edition_number,title,selections,status,revision,created_by';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const EDITION_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
type Kind = 'invalid' | 'conflict' | 'unavailable';

export class OfficialDailyDraftError extends Error {
  constructor(readonly kind: Kind) {
    super('Official Daily editorial draft could not be verified.');
    this.name = 'OfficialDailyDraftError';
  }
}
type Draft = {
  occurrence_id: string; puzzle_date: string; puzzle_number: number;
  edition_key: string; edition_number: number; title: string;
  selections: DailyEditorialSelection[]; status: 'draft' | 'scheduled' | 'issued';
  revision: number; created_by: string;
};
type NewDraft = {
  puzzleDate: string; puzzleNumber: number; editionKey: string;
  editionNumber: number; title: string; selections: DailyEditorialSelection[];
};
/** Reject untrusted editorial input without reflecting user-supplied IDs. */
function invalid(): never { throw new OfficialDailyDraftError('invalid'); }
/** Hide provider details and private clue material on storage failures. */
function unavailable(): never { throw new OfficialDailyDraftError('unavailable'); }
/** Narrow a decoded JSON object without permitting array values. */
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
/** Accept only real calendar dates in the canonical date representation. */
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value + 'T00:00:00.000Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

/** Validate a future secondary draft using portable nine-slot rules. */
export function parseOfficialDailyDraftInput(value: unknown, now: Date): NewDraft {
  if (!record(value) || Object.keys(value).some(key =>
      !['puzzleDate','editionKey','editionNumber','title','canonicalPlayerIds'].includes(key))) invalid();
  if (!validDate(value.puzzleDate) || value.puzzleDate <= getPacificDailyDateString(now)) invalid();
  const puzzleNumber = getDailyPuzzleNumber(value.puzzleDate);
  if (!Number.isSafeInteger(puzzleNumber) || puzzleNumber < 1
      || !Number.isSafeInteger(value.editionNumber) || ((value.editionNumber as number) < 2 || (value.editionNumber as number) > 2147483647)
      || typeof value.editionKey !== 'string' || value.editionKey.length > 64
      || !EDITION_KEY.test(value.editionKey)) invalid();
  const title = parseCustomLineupTitle(
    value.title === undefined ? 'Puzzle ' + String(value.editionNumber) : value.title,
  );
  if (!title.ok || !Array.isArray(value.canonicalPlayerIds)
      || value.canonicalPlayerIds.length !== 9
      || !value.canonicalPlayerIds.every(id =>
        typeof id === 'string' && id.length > 0 && id.trim() === id)) invalid();
  const selections: DailyEditorialSelection[] = value.canonicalPlayerIds.map(
    (canonicalPlayerId: string, index: number) => ({
      slot: index + 1, canonicalPlayerId, source: 'manual',
    }),
  );
  try { validateDailyEditorialSelectionsForContract(selections, 1); }
  catch { invalid(); }
  return {
    puzzleDate: value.puzzleDate, puzzleNumber, editionKey: value.editionKey,
    editionNumber: value.editionNumber as number, title: title.title, selections,
  };
}

/** Fail closed when the database does not return a valid private draft. */
function readDraft(value: unknown): Draft {
  if (!record(value) || typeof value.occurrence_id !== 'string' || !UUID.test(value.occurrence_id)
      || !validDate(value.puzzle_date) || value.puzzle_number !== getDailyPuzzleNumber(value.puzzle_date)
      || typeof value.edition_key !== 'string' || !EDITION_KEY.test(value.edition_key)
      || value.edition_key.length > 64 || !Number.isSafeInteger(value.edition_number)
      || (value.edition_number as number) < 2
      || typeof value.title !== 'string' || !parseCustomLineupTitle(value.title).ok
      || !Array.isArray(value.selections)
      || (value.status !== 'draft' && value.status !== 'scheduled' && value.status !== 'issued')
      || !Number.isSafeInteger(value.revision) || (value.revision as number) < 0
      || typeof value.created_by !== 'string') unavailable();
  try { validateDailyEditorialSelectionsForContract(value.selections as DailyEditorialSelection[], 1); }
  catch { unavailable(); }
  return value as unknown as Draft;
}

/** Create a server-owned draft; recover identical retries by date and edition key. */
export async function createOfficialDailyEditorialDraft(
  client: SupabaseClient, value: unknown, actorId: string, now: Date = new Date(),
) {
  const input = parseOfficialDailyDraftInput(value, now);
  // Do not reserve a date/edition key for unknown or clue-incomplete players.
  // The provisional ID is minted server-side, and stays stable for this insert.
  const occurrenceId = randomUUID();
  try {
    prepareServerOfficialDailyPublication({
      occurrenceId, editionKey: input.editionKey, editionNumber: input.editionNumber,
      title: input.title,
      editorial: { puzzleDate: input.puzzleDate, puzzleNumber: input.puzzleNumber,
        status: 'scheduled', selections: input.selections },
    });
  } catch { invalid(); }
  const row = {
    occurrence_id: occurrenceId,
    puzzle_date: input.puzzleDate, puzzle_number: input.puzzleNumber,
    edition_key: input.editionKey, edition_number: input.editionNumber,
    title: input.title, selections: input.selections,
    created_by: actorId, updated_by: actorId,
  };
  try {
    const inserted = await client.from(TABLE).insert(row).select(COLUMNS).single();
    if (inserted.error === null) {
      const saved = readDraft(inserted.data);
      if (saved.status !== 'draft' || saved.revision !== 0) unavailable();
      return { status: 'created' as const, occurrenceId: saved.occurrence_id, revision: 0 };
    }
    if (inserted.error.code !== '23505') unavailable();
    const existing = await client.from(TABLE).select(COLUMNS)
      .eq('puzzle_date', input.puzzleDate).eq('edition_key', input.editionKey).maybeSingle();
    if (existing.error !== null) unavailable();
    if (existing.data === null) throw new OfficialDailyDraftError('conflict');
    const saved = readDraft(existing.data);
    if (saved.status !== 'draft' || saved.revision !== 0
        || saved.created_by !== actorId || saved.edition_number !== input.editionNumber
        || saved.title !== input.title || !isDeepStrictEqual(saved.selections, input.selections)) {
      throw new OfficialDailyDraftError('conflict');
    }
    return { status: 'existing' as const, occurrenceId: saved.occurrence_id, revision: 0 };
  } catch (error) {
    if (error instanceof OfficialDailyDraftError) throw error;
    unavailable();
  }
}

/** Rename a future unscheduled draft; a stale retry must reload its revision. */
export async function renameOfficialDailyEditorialDraft(
  client: SupabaseClient, occurrenceId: string, expectedRevision: number,
  value: unknown, actorId: string, now: Date = new Date(),
  writeClock: () => Date = () => new Date(),
) {
  const title = parseCustomLineupTitle(value);
  if (typeof occurrenceId !== 'string' || !UUID.test(occurrenceId)
      || !Number.isInteger(expectedRevision) || expectedRevision < 0
      || expectedRevision >= 2147483647 || !title.ok
      || typeof actorId !== 'string' || actorId.trim().length === 0
      || !Number.isFinite(now.getTime())) invalid();
  const today = getPacificDailyDateString(now);
  try {
    const found = await client.from(TABLE).select(COLUMNS)
      .eq('occurrence_id', occurrenceId).maybeSingle();
    if (found.error !== null) unavailable();
    if (found.data === null) throw new OfficialDailyDraftError('conflict');
    const draft = readDraft(found.data);
    if (draft.occurrence_id !== occurrenceId) unavailable();
    if (draft.status !== 'draft' || draft.revision !== expectedRevision
        || draft.puzzle_date <= today) throw new OfficialDailyDraftError('conflict');
    const writeTime = writeClock();
    if (!Number.isFinite(writeTime.getTime())) unavailable();
    const updated = await client.from(TABLE)
      .update({ title: title.title, revision: expectedRevision + 1,
        updated_by: actorId, updated_at: now.toISOString() })
      .eq('occurrence_id', occurrenceId).eq('status', 'draft')
      .eq('revision', expectedRevision).gt('puzzle_date', getPacificDailyDateString(writeTime))
      .select(COLUMNS).maybeSingle();
    if (updated.error !== null) unavailable();
    if (updated.data === null) throw new OfficialDailyDraftError('conflict');
    const saved = readDraft(updated.data);
    if (saved.occurrence_id !== occurrenceId || saved.status !== 'draft'
        || saved.revision !== expectedRevision + 1 || saved.title !== title.title
        || saved.puzzle_date !== draft.puzzle_date || saved.puzzle_number !== draft.puzzle_number
        || saved.edition_key !== draft.edition_key || saved.edition_number !== draft.edition_number
        || saved.created_by !== draft.created_by
        || !isDeepStrictEqual(saved.selections, draft.selections)) unavailable();
    return { status: 'renamed' as const, occurrenceId, revision: saved.revision };
  } catch (error) {
    if (error instanceof OfficialDailyDraftError) throw error;
    unavailable();
  }
}

/** Validate clues privately before a revision-checked scheduling update. */
export async function scheduleOfficialDailyEditorialDraft(
  client: SupabaseClient, occurrenceId: string, expectedRevision: number,
  actorId: string, now: Date = new Date(),
) {
  if (typeof occurrenceId !== 'string' || !UUID.test(occurrenceId)
      || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) invalid();
  try {
    const found = await client.from(TABLE).select(COLUMNS)
      .eq('occurrence_id', occurrenceId).maybeSingle();
    if (found.error !== null) unavailable();
    if (found.data === null) throw new OfficialDailyDraftError('conflict');
    const draft = readDraft(found.data);
    if (draft.puzzle_date <= getPacificDailyDateString(now)) {
      throw new OfficialDailyDraftError('conflict');
    }
    if (draft.status === 'scheduled' && draft.revision === expectedRevision + 1) {
      return { status: 'existing' as const, occurrenceId, revision: draft.revision };
    }
    if (draft.status !== 'draft' || draft.revision !== expectedRevision) {
      throw new OfficialDailyDraftError('conflict');
    }
    const publication: OfficialDailyPublicationInput = {
      occurrenceId: draft.occurrence_id, editionKey: draft.edition_key,
      editionNumber: draft.edition_number, title: draft.title,
      editorial: {
        puzzleDate: draft.puzzle_date, puzzleNumber: draft.puzzle_number,
        status: 'scheduled', selections: draft.selections,
      },
    };
    try { prepareServerOfficialDailyPublication(publication); }
    catch { invalid(); }
    const updated = await client.from(TABLE)
      .update({ status: 'scheduled', revision: expectedRevision + 1,
        updated_by: actorId, updated_at: now.toISOString() })
      .eq('occurrence_id', occurrenceId).eq('status', 'draft').eq('revision', expectedRevision)
      .select(COLUMNS).maybeSingle();
    if (updated.error !== null) unavailable();
    if (updated.data === null) throw new OfficialDailyDraftError('conflict');
    const scheduled = readDraft(updated.data);
    if (scheduled.occurrence_id !== occurrenceId || scheduled.status !== 'scheduled'
        || scheduled.revision !== expectedRevision + 1) unavailable();
    return { status: 'scheduled' as const, occurrenceId, revision: scheduled.revision };
  } catch (error) {
    if (error instanceof OfficialDailyDraftError) throw error;
    unavailable();
  }
}


/**
 * Replace exactly one draft-only batting-order slot using a revision CAS.
 * Never edit issued/scheduled lineups or return private clue material.
 */
export async function replaceOfficialDailyEditorialDraftPlayer(
  client: SupabaseClient,
  occurrenceId: string,
  expectedRevision: number,
  slot: number,
  canonicalPlayerId: string,
  actorId: string,
  now: Date = new Date(),
  writeClock: () => Date = () => new Date(),
): Promise<{ status: 'updated' | 'existing'; occurrenceId: string; revision: number }> {
  if (typeof occurrenceId !== 'string' || !UUID.test(occurrenceId)
      || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0
      || !Number.isInteger(slot) || slot < 1 || slot > 9
      || typeof canonicalPlayerId !== 'string'
      || canonicalPlayerId.length === 0 || canonicalPlayerId.length > 200
      || canonicalPlayerId.trim() !== canonicalPlayerId
      || typeof actorId !== 'string' || actorId.trim().length === 0
      || !Number.isFinite(now.getTime())) invalid();

  try {
    const found = await client.from(TABLE).select(COLUMNS)
      .eq('occurrence_id', occurrenceId).maybeSingle();
    if (found.error !== null) unavailable();
    if (found.data === null) throw new OfficialDailyDraftError('conflict');
    const draft = readDraft(found.data);
    if (draft.occurrence_id !== occurrenceId || draft.status !== 'draft'
        || draft.revision !== expectedRevision
        || draft.puzzle_date <= getPacificDailyDateString(now)) {
      throw new OfficialDailyDraftError('conflict');
    }

    const prior = draft.selections.find(selection => selection.slot === slot);
    if (prior === undefined) unavailable();
    if (prior.canonicalPlayerId === canonicalPlayerId) {
      return { status: 'existing', occurrenceId, revision: expectedRevision };
    }

    const selections = draft.selections.map(selection =>
      selection.slot === slot
        ? { ...selection, canonicalPlayerId, source: 'manual' as const }
        : selection,
    );
    try {
      validateDailyEditorialSelectionsForContract(selections, 1);
      prepareServerOfficialDailyPublication({
        occurrenceId, editionKey: draft.edition_key,
        editionNumber: draft.edition_number, title: draft.title,
        editorial: {
          puzzleDate: draft.puzzle_date, puzzleNumber: draft.puzzle_number,
          status: 'scheduled', selections,
        },
      });
    } catch { invalid(); }

    const writeTime = writeClock();
    if (!Number.isFinite(writeTime.getTime())) unavailable();
    const updated = await client.from(TABLE)
      .update({
        selections, revision: expectedRevision + 1,
        updated_by: actorId, updated_at: now.toISOString(),
      })
      .eq('occurrence_id', occurrenceId)
      .eq('status', 'draft')
      .eq('revision', expectedRevision)
      .gt('puzzle_date', getPacificDailyDateString(writeTime))
      .select(COLUMNS).maybeSingle();
    if (updated.error !== null) unavailable();
    if (updated.data === null) throw new OfficialDailyDraftError('conflict');
    const revised = readDraft(updated.data);
    if (revised.occurrence_id !== occurrenceId || revised.status !== 'draft'
        || revised.revision !== expectedRevision + 1
        || revised.puzzle_date !== draft.puzzle_date
        || revised.puzzle_number !== draft.puzzle_number
        || revised.edition_key !== draft.edition_key
        || revised.edition_number !== draft.edition_number
        || revised.title !== draft.title
        || !isDeepStrictEqual(revised.selections, selections)) unavailable();

    return { status: 'updated', occurrenceId, revision: revised.revision };
  } catch (error) {
    if (error instanceof OfficialDailyDraftError) throw error;
    unavailable();
  }
}

/** Find an exact future edition for private recovery after a lost create response. */
export async function findOfficialDailyEditorialDraftForRecovery(
  client: SupabaseClient, puzzleDate: unknown, editionKey: unknown, now: Date = new Date(),
  expectedCreator?: string,
) {
  if (!Number.isFinite(now.getTime()) || !validDate(puzzleDate)
      || puzzleDate <= getPacificDailyDateString(now) || typeof editionKey !== 'string'
      || editionKey.length > 64 || !EDITION_KEY.test(editionKey)) invalid();
  try {
    const found = await client.from(TABLE).select(COLUMNS)
      .eq('puzzle_date', puzzleDate).eq('edition_key', editionKey).maybeSingle();
    if (found.error !== null) unavailable();
    if (found.data === null) return null;
    const draft = readDraft(found.data);
    if (draft.puzzle_date !== puzzleDate || draft.edition_key !== editionKey) unavailable();
    if (expectedCreator !== undefined && draft.created_by !== expectedCreator) {
      throw new OfficialDailyDraftError('conflict');
    }
    const preview = await readOfficialDailyEditorialDraftPreview(client, draft.occurrence_id, now);
    if (preview.puzzleDate !== puzzleDate || preview.editionKey !== editionKey) unavailable();
    return preview;
  } catch (error) {
    if (error instanceof OfficialDailyDraftError) throw error;
    unavailable();
  }
}

/** Edit a future roster or title. A reviewed scheduled revision returns to draft. */
export async function replaceOfficialDailyEditorialDraftRoster(
  client: SupabaseClient, occurrenceId: string, expectedRevision: number,
  canonicalPlayerIds: unknown, actorId: string, now: Date = new Date(),
  writeClock: () => Date = () => new Date(),
  expectedStatus: 'draft' | 'scheduled' = 'draft',
  replacementTitle?: string,
) {
  if (typeof occurrenceId !== 'string' || !UUID.test(occurrenceId)
      || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= 2147483647
      || typeof actorId !== 'string' || actorId.trim().length === 0 || !Number.isFinite(now.getTime())) invalid();
  try {
    const found = await client.from(TABLE).select(COLUMNS).eq('occurrence_id', occurrenceId).maybeSingle();
    if (found.error !== null) unavailable();
    if (found.data === null) throw new OfficialDailyDraftError('conflict');
    const draft = readDraft(found.data);
    if (draft.occurrence_id !== occurrenceId || draft.status !== expectedStatus
        || draft.revision !== expectedRevision || draft.puzzle_date <= getPacificDailyDateString(now)) {
      throw new OfficialDailyDraftError('conflict');
    }
    const parsed = parseOfficialDailyDraftInput({ puzzleDate: draft.puzzle_date, editionKey: draft.edition_key,
      editionNumber: draft.edition_number, title: replacementTitle ?? draft.title, canonicalPlayerIds }, now);
    if (draft.status === 'draft' && draft.title === parsed.title
        && isDeepStrictEqual(draft.selections, parsed.selections)) {
      return { status: 'existing' as const, occurrenceId, revision: expectedRevision };
    }
    try {
      prepareServerOfficialDailyPublication({ occurrenceId, editionKey: draft.edition_key,
        editionNumber: draft.edition_number, title: parsed.title,
        editorial: { puzzleDate: draft.puzzle_date, puzzleNumber: draft.puzzle_number,
          status: 'scheduled', selections: parsed.selections } });
    } catch { invalid(); }
    const writeTime = writeClock();
    if (!Number.isFinite(writeTime.getTime())) unavailable();
    const updated = await client.from(TABLE).update({ ...(expectedStatus === 'scheduled' ? { status: 'draft' } : {}),
      ...(replacementTitle === undefined ? {} : { title: parsed.title }), selections: parsed.selections,
      revision: expectedRevision + 1, updated_by: actorId, updated_at: now.toISOString() })
      .eq('occurrence_id', occurrenceId).eq('status', expectedStatus).eq('revision', expectedRevision)
      .gt('puzzle_date', getPacificDailyDateString(writeTime)).select(COLUMNS).maybeSingle();
    if (updated.error !== null) unavailable();
    if (updated.data === null) throw new OfficialDailyDraftError('conflict');
    const saved = readDraft(updated.data);
    if (saved.occurrence_id !== occurrenceId || saved.status !== 'draft'
        || saved.revision !== expectedRevision + 1 || saved.puzzle_date !== draft.puzzle_date
        || saved.puzzle_number !== draft.puzzle_number || saved.edition_key !== draft.edition_key
        || saved.edition_number !== draft.edition_number || saved.title !== parsed.title
        || saved.created_by !== draft.created_by || !isDeepStrictEqual(saved.selections, parsed.selections)) unavailable();
    return { status: 'updated' as const, occurrenceId, revision: saved.revision };
  } catch (error) {
    if (error instanceof OfficialDailyDraftError) throw error;
    unavailable();
  }
}

/** Exact private editorial roster preview; neither public clue transport nor issuance. */
export type OfficialDailyDraftPreview = Readonly<{
  occurrenceId: string; puzzleDate: string; puzzleNumber: number;
  editionKey: string; editionNumber: number; title: string;
  status: 'draft' | 'scheduled' | 'issued'; revision: number;
  canSchedule: boolean;
  selections: readonly Readonly<{
    slot: number; canonicalPlayerId: string; displayName: string | null;
  }>[];
}>;

/** Auth and feature admission are enforced by the private HTTP adapter. */
export async function readOfficialDailyEditorialDraftPreview(
  client: SupabaseClient, occurrenceId: string, now: Date = new Date(),
): Promise<OfficialDailyDraftPreview> {
  if (typeof occurrenceId !== 'string' || !UUID.test(occurrenceId)
      || !Number.isFinite(now.getTime())) invalid();
  try {
    const found = await client.from(TABLE).select(COLUMNS)
      .eq('occurrence_id', occurrenceId).maybeSingle();
    if (found.error !== null) unavailable();
    if (found.data === null) throw new OfficialDailyDraftError('conflict');
    const draft = readDraft(found.data);
    if (draft.occurrence_id !== occurrenceId) unavailable();
    const selections = [...draft.selections].sort((a, b) => a.slot - b.slot)
      .map(({ slot, canonicalPlayerId }) => ({
        slot, canonicalPlayerId,
        displayName: getCanonicalDailyPlayer(canonicalPlayerId)?.displayName ?? null,
      }));
    let canSchedule = false;
    if (draft.status === 'draft' && draft.puzzle_date > getPacificDailyDateString(now)
        && selections.every(selection => selection.displayName !== null)) {
      try {
        // Reuse the existing writer's canonical clue materializer. Do not
        // return the hidden snapshot or any diagnostic exception.
        prepareServerOfficialDailyPublication({
          occurrenceId: draft.occurrence_id, editionKey: draft.edition_key,
          editionNumber: draft.edition_number, title: draft.title,
          editorial: {
            puzzleDate: draft.puzzle_date, puzzleNumber: draft.puzzle_number,
            status: 'scheduled', selections: draft.selections,
          },
        });
        canSchedule = true;
      } catch {
        // A preview cannot override the revision-checked scheduling validator.
      }
    }
    return {
      occurrenceId: draft.occurrence_id, puzzleDate: draft.puzzle_date,
      puzzleNumber: draft.puzzle_number, editionKey: draft.edition_key,
      editionNumber: draft.edition_number, title: draft.title,
      status: draft.status, revision: draft.revision, canSchedule, selections,
    };
  } catch (error) {
    if (error instanceof OfficialDailyDraftError) throw error;
    unavailable();
  }
}
