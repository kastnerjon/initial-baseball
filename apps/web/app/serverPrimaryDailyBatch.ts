import 'server-only';
import { createHash } from 'node:crypto';
import { prepareOriginalPrimaryFields } from './serverPreparedPrimary';
import {
  correctScheduledDailyPuzzleLineup, createDailyPuzzleDraft, getDailyPuzzleNumber, scheduleDailyPuzzle,
  type DailyPuzzleRepository,
} from '@initial-baseball/daily';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createDailyAdminWorkflow } from './dailyAdminWorkflow';
import { parseDailyChatOpsLineupRequest } from './dailyChatOpsLineupRequest';
import { getPacificDailyDateString } from './getPacificDailyDateString';
import { createSupabaseDailyPuzzleRepository } from './supabaseDailyPuzzleRepository';
import { encodeDailyPuzzleInsert } from './supabaseDailyPuzzleRowCodec';
import { invalidatePublicDailyPuzzleCache } from './publicDailyPuzzleCache';

const actorId = 'chatops:assistant';

export async function processPrimaryDailyNotification(
  db: SupabaseClient, claim: { lease: string; requested: unknown; reviewed: unknown }, schedulingEnabled: boolean,
) {
  const repository = createSupabaseDailyPuzzleRepository(db);
  const input = parseDailyChatOpsLineupRequest(claim.requested);
  const expectedRevision = (claim.requested as { expectedRevision?: unknown }).expectedRevision;
  const today = getPacificDailyDateString();
  const recovery = input.puzzleDate === '2026-12-27' && input.puzzleDate === today && expectedRevision === undefined;
  if (!input.schedule || (!recovery && input.puzzleDate <= today)) throw new Error('Future schedule required');
  const existing = await repository.getByDate(input.puzzleDate);
  if (expectedRevision === undefined && existing) throw new Error('Primary date already exists');
  if (expectedRevision !== undefined && (!Number.isSafeInteger(expectedRevision)
    || !existing || existing.status !== 'scheduled' || existing.revision !== expectedRevision)) {
    throw new Error('Scheduled primary revision changed');
  }
  const occurredAt = new Date().toISOString();
  const candidate = existing ? correctScheduledDailyPuzzleLineup(existing, {
    canonicalPlayerIds: input.canonicalPlayerIds, actorId, occurredAt,
  }) : createDailyPuzzleDraft({
    id: `daily-${input.puzzleDate}-v1`, puzzleDate: input.puzzleDate,
    puzzleNumber: getDailyPuzzleNumber(input.puzzleDate), actorId, occurredAt,
    selections: input.canonicalPlayerIds.map((canonicalPlayerId, index) => ({ slot: index + 1, canonicalPlayerId, source: 'manual' })),
  });
  // Review the exact proposed lineup. Neither preparation nor
  // history validation can write editorial rows. Existing workflow supplies
  // canonical eligibility, rank bands and actual fallback usage history.
  const reviewRepository: DailyPuzzleRepository = {
    getByDate: date => date === candidate.puzzleDate ? Promise.resolve(candidate) : repository.getByDate(date),
    async listByDateRange(start, end) {
      const existing = await repository.listByDateRange(start, end);
      return start <= candidate.puzzleDate && candidate.puzzleDate <= end
        ? [...existing.filter(row => row.puzzleDate !== candidate.puzzleDate), candidate] : existing;
    },
    async save() { throw new Error('Review is read only'); },
  };
  const [puzzle] = await createDailyAdminWorkflow(reviewRepository).getHorizon(candidate.puzzleDate, 1);
  if (!puzzle || puzzle.selections.length !== 9 || puzzle.selections.some(s => !s.player?.revealReady)) {
    throw new Error('Primary candidate unavailable');
  }
  const scheduled = existing ? candidate : scheduleDailyPuzzle(candidate, { actorId, occurredAt });
  const fields = recovery
    ? await prepareOriginalPrimaryFields(scheduled, process.env, getPacificDailyDateString, 'missing-dec27')
    : await prepareOriginalPrimaryFields(scheduled);
  if ((existing || recovery) && !fields.prepared_snapshot) throw new Error('Prepared primary required for revision');
  const preparedDigest = fields.prepared_snapshot
    ? createHash('sha256').update(JSON.stringify(fields.prepared_snapshot)).digest('hex') : undefined;
  const preview = {
    ...(preparedDigest === undefined ? {} : { preparedDigest }),
    ...(existing ? { expectedRevision: existing.revision } : {}),
    recordId: candidate.id, puzzleDate: candidate.puzzleDate, puzzleNumber: candidate.puzzleNumber,
    selections: puzzle.selections.map(s => ({
      slot: s.slot, canonicalPlayerId: s.player!.canonicalPlayerId, displayName: s.player!.player.displayName,
    })), validation: puzzle.validation,
  };
  if (claim.reviewed === null) {
    const done = await db.rpc('finish_daily_batch_item', {
      p_lease: claim.lease, p_preview: preview, p_puzzle: null, p_failed: false,
    });
    if (done.error || done.data !== true) throw new Error('Primary review reconciliation required');
    return;
  }
  // Never silently add a new warning after review. Sibling scheduling may
  // remove a fallback-use warning, but cannot authorize a newly repeated player.
  const approved = claim.reviewed as Partial<typeof preview>;
  if (!schedulingEnabled || !approved.validation || preview.validation.slots.some((slot, index) =>
      slot.warnings.some(warning => !approved.validation?.slots[index]?.warnings.includes(warning))) ||
    preview.validation.warnings.some(warning => !approved.validation?.warnings.includes(warning)) ||
    approved.preparedDigest !== preview.preparedDigest ||
    approved.expectedRevision !== preview.expectedRevision ||
    approved.recordId !== preview.recordId ||
    approved.puzzleDate !== preview.puzzleDate || approved.puzzleNumber !== preview.puzzleNumber ||
    JSON.stringify(approved.selections?.map(s => [s.slot,s.canonicalPlayerId,s.displayName])) !==
      JSON.stringify(preview.selections.map(s => [s.slot,s.canonicalPlayerId,s.displayName]))) {
    throw new Error('Primary approval changed');
  }
  const done = await db.rpc(existing ? 'finish_primary_daily_revision' : 'finish_primary_daily_schedule', {
    p_lease: claim.lease, p_record: { ...encodeDailyPuzzleInsert(scheduled), ...fields },
  });
  if (done.error || done.data !== true) throw new Error('Primary scheduling reconciliation required');
  invalidatePublicDailyPuzzleCache();
}
