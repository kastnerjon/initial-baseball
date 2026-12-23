import 'server-only';
import { validateDailyAtBatResult, validateDailyCompletedResult } from '@initial-baseball/engine';
import { DAILY_AT_BAT_RESULT_SCHEMA_VERSION, DAILY_COMPLETED_RESULT_SCHEMA_VERSION,
  type DailyAtBatResult, type DailyCompletedResult } from '@initial-baseball/shared';
import type { createPrimaryDailySignedRuntime } from './primaryDailySignedRuntime';
import type { PrimaryDailyAdmission } from './primaryDailyAttemptProof';

export type PrimaryDailyCompletionEnvelope = {
  attemptId: string;
  startedAt: string;
  browserDigest: string;
  accountId: string | null;
  purpose: PrimaryDailyAdmission;
  completion: DailyCompletedResult;
  atBats: DailyAtBatResult[];
};
export type PrimaryDailyCompletionStore = {
  commit(input: PrimaryDailyCompletionEnvelope): Promise<{ status: 'created' | 'existing'; eligible: boolean }>;
};

/** Private source-only terminal service. The caller supplies a runtime from an
 * authoritative exact frozen publication, a verified browser and fresh Auth.
 * Only a verified terminal proof, not client-authored score facts, enters here.
 */
export function createPrimaryDailyCompletionService(
  runtime: Pick<ReturnType<typeof createPrimaryDailySignedRuntime>, 'verifyCompleted'>,
  store: PrimaryDailyCompletionStore,
) {
  return {
    async submit(token: string, verifiedAccountId: string | null) {
      const { proof, accountId, puzzle, browserDigest } = runtime.verifyCompleted(token, verifiedAccountId);
      const submissionId = 'primary-signed-' + proof.attemptId;
      const common = { puzzleId: proof.puzzleId, puzzleDate: proof.puzzleDate,
        puzzleNumber: puzzle.puzzleNumber, rulesetVersion: proof.rulesetVersion };
      const completion = validateDailyCompletedResult({ puzzle, rulesetVersion: proof.rulesetVersion,
        submission: { ...common, schemaVersion: DAILY_COMPLETED_RESULT_SCHEMA_VERSION, submissionId,
          completedAtBats: proof.atBats } });
      if (!completion.ok) throw new Error('Invalid Primary Daily terminal proof.');
      const atBats: DailyAtBatResult[] = [];
      for (const atBat of proof.atBats) {
        const row = validateDailyAtBatResult({ puzzle, rulesetVersion: proof.rulesetVersion,
          submission: { ...common, schemaVersion: DAILY_AT_BAT_RESULT_SCHEMA_VERSION,
            attemptId: submissionId, atBat } });
        if (!row.ok) throw new Error('Invalid Primary Daily terminal proof.');
        atBats.push(row.result);
      }
      if (atBats.length !== 9) throw new Error('Invalid Primary Daily terminal proof.');
      const result = await store.commit({ attemptId: proof.attemptId, startedAt: new Date(proof.startedAt).toISOString(),
        browserDigest, accountId, purpose: proof.purpose, completion: completion.result, atBats });
      return { submissionId, ...result };
    },
  };
}
