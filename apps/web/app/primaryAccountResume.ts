import type { DailyCompletedAtBat, DailyPublicPuzzle } from '@initial-baseball/shared';
import { normalizeDailyTerminalAtBat } from '@initial-baseball/engine';
import type { DailyHintBundle } from './dailyRuntimeContracts';
import { validateOfficialDailyEditionHintsResponse } from './officialDailyEditionHttpTransport';
import { resultRecord, type AccountLineupContext, type PrimaryAccountCheckpointStatus } from './accountGameResultsContract';
import { withPrimaryBrowserCredential } from './useSignedGameCompletion';
import { postDailyGameplayJson } from './dailyGameplayRequestController';

export type PrimaryAccountResume = Readonly<{
  kind: 'active'; lineupId: string; attemptId: string; revision: number;
  progressionToken: string; hintBundle: DailyHintBundle;
  completedAtBats: DailyCompletedAtBat[]; strikeCount: number; resolvedNames: string[];
}>;
export type ResumedAccountLineupContext = AccountLineupContext & { primaryResume?: PrimaryAccountResume };
const invalid = () => new Error('Saved game unavailable.');
const token = (value: unknown): value is string => typeof value === 'string'
  && value.length <= 4096 && /^primary-daily-signed-attempt-v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value);
const exact = (value: Record<string,unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value,k));

/** Strict response shape. The browser never verifies or mints signed facts;
 * the owner-verified server response is the display authority. */
export function decodePrimaryAccountResume(value: unknown, lineupId: string, expected: PrimaryAccountCheckpointStatus):
  PrimaryAccountResume | {kind:'completed';lineupId:string} {
  if (!resultRecord(value) || value.lineupId !== lineupId) throw invalid();
  if (value.kind === 'completed' && exact(value,['kind','lineupId'])) return {kind:'completed',lineupId};
  if (expected.kind !== 'active' || value.kind !== 'active'
    || !exact(value,['kind','lineupId','attemptId','revision','progressionToken','hintBundle','completedAtBats','strikeCount','resolvedNames'])
    || value.attemptId !== expected.attemptId || typeof value.revision !== 'number'
    || !Number.isSafeInteger(value.revision) || value.revision < expected.revision || value.revision > 27
    || !token(value.progressionToken) || !Array.isArray(value.completedAtBats) || value.completedAtBats.length > 8
    || !Array.isArray(value.resolvedNames) || value.resolvedNames.length !== value.completedAtBats.length
    || !value.resolvedNames.every(x=>typeof x==='string' && x.trim().length>0 && x.length<=200)
    || typeof value.strikeCount !== 'number' || !Number.isInteger(value.strikeCount)
    || value.strikeCount<0 || value.strikeCount>2) throw invalid();
  const {hintBundle}=validateOfficialDailyEditionHintsResponse({hintBundle:value.hintBundle});
  if (hintBundle.pitchNumber !== value.completedAtBats.length+1
    || !hintBundle.checkpoints.every(x=>token(x.progressionToken))
    || value.revision < value.completedAtBats.length+value.strikeCount) throw invalid();
  const facts: DailyCompletedAtBat[]=[];
  for (const [i,raw] of value.completedAtBats.entries()) {
    if (!resultRecord(raw) || !exact(raw,['pitchNumber','initials','outcome','hintsRevealed','wrongGuesses','resolution'])
      || typeof raw.initials !== 'string' || raw.initials.length<1 || raw.initials.length>20) throw invalid();
    const fact=normalizeDailyTerminalAtBat(raw,{pitchNumber:i+1,initials:raw.initials});
    if (!fact.ok) throw invalid();
    facts.push(fact.atBat);
  }
  return {kind:'active',lineupId,attemptId:expected.attemptId,revision:value.revision,
    progressionToken:value.progressionToken,hintBundle,completedAtBats:facts,strikeCount:value.strikeCount,
    resolvedNames:value.resolvedNames as string[]};
}

export function assertPrimaryResumePuzzle(resume: PrimaryAccountResume,puzzle: DailyPublicPuzzle) {
  if (resume.lineupId!==puzzle.id || puzzle.pitches.length!==9
    || resume.completedAtBats.some((fact,i)=>!normalizeDailyTerminalAtBat(fact,puzzle.pitches[i]).ok)) throw invalid();
}

export async function fetchPrimaryAccountResume(context:AccountLineupContext,lineupId:string,signal:AbortSignal) {
  const expected=context.primaryCheckpoint;
  if (!context.accountId || !expected) throw invalid();
  const value=await withPrimaryBrowserCredential(inner=>postDailyGameplayJson<unknown>(
    '/api/daily/account-resume',{lineupId},{'x-expected-account-id':context.accountId!},inner),undefined,signal);
  return decodePrimaryAccountResume(value,lineupId,expected);
}
