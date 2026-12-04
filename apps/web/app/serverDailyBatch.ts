import 'server-only';
import { processPrimaryDailyNotification } from './serverPrimaryDailyBatch';
import { isDeepStrictEqual } from 'node:util';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OfficialDailyDraftPreview as Preview } from './serverOfficialDailyEditorialDrafts';
import {
  createOfficialDailyEditorialDraft,
  findOfficialDailyEditorialDraftForRecovery,
  parseOfficialDailyDraftInput,
  readOfficialDailyEditorialDraftPreview,
  scheduleOfficialDailyEditorialDraft,
} from './serverOfficialDailyEditorialDrafts';
import { issuePrivateOfficialDaily } from './serverOfficialDailyIssuance';

const actor = 'chatops:assistant';

async function prepare(db: SupabaseClient, requested: unknown) {
  const input = parseOfficialDailyDraftInput(requested, new Date());
  const existing = await findOfficialDailyEditorialDraftForRecovery(
    db,
    input.puzzleDate,
    input.editionKey,
    new Date(),
    actor,
  );
  const draft =
    existing ??
    (await readOfficialDailyEditorialDraftPreview(
      db,
      (await createOfficialDailyEditorialDraft(db, requested, actor)).occurrenceId,
    ));
  const selections = draft.selections.map(({ slot, canonicalPlayerId }) => ({
    slot,
    canonicalPlayerId,
    source: 'manual',
  }));
  if (
    !draft.canSchedule ||
    draft.status !== 'draft' ||
    !isDeepStrictEqual(input, {
      puzzleDate: draft.puzzleDate,
      puzzleNumber: draft.puzzleNumber,
      editionKey: draft.editionKey,
      editionNumber: draft.editionNumber,
      title: draft.title,
      selections,
    })
  )
    throw new Error('Review required');
  return draft;
}

async function publish(db: SupabaseClient, approved: Preview) {
  const id = approved.occurrenceId;
  const current = await readOfficialDailyEditorialDraftPreview(db, id);
  // Scheduling increments once. Immutable issuance preserves the scheduled revision.
  const expected =
    current.status === 'draft'
      ? approved
      : {
          ...approved,
          status: current.status,
          canSchedule: false,
          revision: approved.revision + 1,
        };
  // An issued occurrence is verified against its immutable snapshot by the
  // issuer. Live display-name corrections cannot change that identity.
  const stable = ({ selections, ...identity }: Preview) => ({
    ...identity,
    selections: selections.map(({ slot, canonicalPlayerId }) => ({ slot, canonicalPlayerId })),
  });
  const matches = current.status === 'issued'
    ? isDeepStrictEqual(stable(current), stable(expected))
    : isDeepStrictEqual(current, expected);
  if (approved.status !== 'draft' || !approved.canSchedule || !matches) {
    throw new Error('Review changed');
  }
  if (current.status === 'draft') {
    await scheduleOfficialDailyEditorialDraft(db, id, approved.revision, actor);
  }
  // The issuer checks the scheduled revision and reads the frozen publication on retries.
  return (await issuePrivateOfficialDaily(db, id, approved.revision + 1)).puzzleId;
}

export async function processDailyNotification(
  db: SupabaseClient, ticket: string, issuanceEnabled: boolean,
  primarySchedulingEnabled = false, primaryOnly = false,
) {
  const claim = await db.rpc(primaryOnly ? 'claim_primary_daily_batch_item' : 'claim_daily_batch_item', {
    p_ticket: ticket,
  });
  if (claim.error || !claim.data || (primaryOnly && claim.data.kind !== 'primary')) return;
  const { lease, requested, reviewed } = claim.data;
  if (claim.data.kind === 'primary') {
    try { await processPrimaryDailyNotification(db, claim.data, primarySchedulingEnabled); }
    catch {
      await db.rpc('finish_daily_batch_item', { p_lease: lease, p_preview: null, p_puzzle: null, p_failed: true });
    }
    return;
  }
  let preview: Preview | null = null;
  let puzzle: string | null = null;
  let failed = false;
  try {
    if (reviewed === null) preview = await prepare(db, requested);
    else if (issuanceEnabled) puzzle = await publish(db, reviewed);
    else failed = true;
  } catch {
    failed = true;
  }
  const result = await db.rpc('finish_daily_batch_item', {
    p_lease: lease,
    p_preview: preview,
    p_puzzle: puzzle,
    p_failed: failed,
  });
  if (result.error || result.data !== true) throw new Error('Private reconciliation required');
}
