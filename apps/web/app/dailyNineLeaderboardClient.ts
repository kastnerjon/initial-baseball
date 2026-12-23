'use client';
import type { DailyPublicPuzzle } from '@initial-baseball/shared';
export type DailyNineLeaderboardView = {
  totalEntries: number;
  leaders: Array<{ displayName: string; points: number; rank: number }>;
  ownEntry: { displayName: string; points: number; rank: number; hasStoredName?: boolean } | null;
  automaticEntries?: true;
  namingPaused?: true;
};
const PATH = '/api/daily/leaderboard';
export async function readDailyNineLeaderboard(
  puzzle: Pick<DailyPublicPuzzle, 'id' | 'puzzleDate' | 'puzzleNumber'>,
  signal: AbortSignal,
): Promise<DailyNineLeaderboardView> {
  const search = new URLSearchParams({
    puzzleId: puzzle.id, date: puzzle.puzzleDate,
    number: String(puzzle.puzzleNumber), ruleset: 'points-v4',
  });
  return readResponse(await fetch(PATH + '?' + search, { signal, headers: { 'cache-control': 'no-store' } }));
}
/** Expected identity is a stale-view fence, never a result or account selector. */
export async function readSignedDailyNineLeaderboard(
  puzzle: Pick<DailyPublicPuzzle, 'id' | 'puzzleDate' | 'puzzleNumber'>,
  own: boolean, signal?: AbortSignal, expectedAccountId: string | null = null,
): Promise<DailyNineLeaderboardView> {
  const search = new URLSearchParams({ puzzleId: puzzle.id, date: puzzle.puzzleDate,
    number: String(puzzle.puzzleNumber), ruleset: 'points-v4', scope: own ? 'own' : 'public' });
  const view = await readResponse(await fetch(PATH + '?' + search, {
    cache: 'no-store', credentials: 'same-origin', ...(signal === undefined ? {} : { signal }),
    ...(own ? { headers: { 'x-expected-account-id': expectedAccountId ?? 'guest' } } : {}),
  }));
  if (!view.automaticEntries || (!own && view.ownEntry !== null)) throw new Error('Invalid signed leaderboard response.');
  return view;
}
export async function submitSignedDailyNineLeaderboardName(
  puzzle: Pick<DailyPublicPuzzle, 'id' | 'puzzleDate' | 'puzzleNumber'>, displayName: string, expectedAccountId: string | null = null,
): Promise<DailyNineLeaderboardView> {
  const view = await post({ action: 'signed_name', puzzleId: puzzle.id, puzzleDate: puzzle.puzzleDate,
    puzzleNumber: puzzle.puzzleNumber, rulesetVersion: 'points-v4', displayName }, undefined, { 'x-expected-account-id': expectedAccountId ?? 'guest' });
  if (!view.automaticEntries || !view.ownEntry?.hasStoredName) throw new Error('Invalid signed name response.');
  return view;
}
export async function readOwnDailyNineLeaderboardRank(
  submissionId: string, signal: AbortSignal,
): Promise<DailyNineLeaderboardView> {
  return post({ action: 'rank', submissionId }, signal);
}
export async function submitDailyNineLeaderboardName(
  submissionId: string, displayName: string,
): Promise<DailyNineLeaderboardView> {
  return post({ action: 'submit', submissionId, displayName });
}
function officialLeaderboardPath(puzzle: Pick<DailyPublicPuzzle, 'id' | 'puzzleDate'>): string {
  return '/api/daily/editions/' + encodeURIComponent(puzzle.id) + '/leaderboard';
}
export async function readOfficialDailyNineLeaderboard(
  puzzle: Pick<DailyPublicPuzzle, 'id' | 'puzzleDate'>, signal?: AbortSignal,
): Promise<DailyNineLeaderboardView> {
  const search = new URLSearchParams({ date: puzzle.puzzleDate, ruleset: 'points-v4' });
  return readResponse(await fetch(officialLeaderboardPath(puzzle) + '?' + search, {
    cache: 'no-store', credentials: 'same-origin', ...(signal === undefined ? {} : { signal }),
  }));
}
export async function submitOfficialDailyNineLeaderboardName(
  puzzle: Pick<DailyPublicPuzzle, 'id' | 'puzzleDate'>, displayName: string,
): Promise<DailyNineLeaderboardView> {
  return readResponse(await fetch(officialLeaderboardPath(puzzle), {
    method: 'POST', cache: 'no-store', credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ date: puzzle.puzzleDate, ruleset: 'points-v4', displayName }),
  }));
}
async function post(payload: unknown, signal?: AbortSignal, headers?: Record<string, string>): Promise<DailyNineLeaderboardView> {
  return readResponse(await fetch(PATH, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(payload),
    ...(signal === undefined ? {} : { signal }),
  }));
}
async function readResponse(response: Response): Promise<DailyNineLeaderboardView> {
  if (!response.ok) throw new Error('Leaderboard response unavailable.');
  return decodeDailyNineLeaderboard(await response.json() as unknown);
}
export function decodeDailyNineLeaderboard(value: unknown): DailyNineLeaderboardView {
  if (!record(value) || !Number.isSafeInteger(value.totalEntries)
    || (value.totalEntries as number) < 0 || !Array.isArray(value.leaders)
    || value.leaders.length > 10) throw new Error('Invalid leaderboard response.');
  const totalEntries = value.totalEntries as number;
  const leaders = value.leaders.map((row: unknown) => decodeEntry(row, totalEntries));
  if (value.automaticEntries !== undefined && value.automaticEntries !== true) throw new Error('Invalid leaderboard mode.');
  const automatic = value.automaticEntries === true;
  if (value.namingPaused !== undefined && (value.namingPaused !== true || automatic)) throw new Error('Invalid naming pause.');
  const own = value.ownEntry;
  const decodedOwn = own === null ? null : decodeEntry(own, totalEntries);
  if (automatic && decodedOwn !== null && (!record(own) || typeof own.hasStoredName !== 'boolean')) {
    throw new Error('Missing stored-name state.');
  }
  const ownEntry = decodedOwn !== null && automatic && record(own)
    ? { ...decodedOwn, hasStoredName: own.hasStoredName as boolean } : decodedOwn;
  return { totalEntries, leaders, ownEntry, ...(automatic ? { automaticEntries: true as const } : {}),
    ...(value.namingPaused === true ? { namingPaused: true as const } : {}) };
}
function decodeEntry(value: unknown, totalEntries: number) {
  if (!record(value) || typeof value.displayName !== 'string'
    || value.displayName.length < 1 || value.displayName.length > 32
    || typeof value.points !== 'number' || !Number.isFinite(value.points)
    || value.points < 0 || value.points > 36 || !Number.isSafeInteger(value.points * 2)
    || !Number.isSafeInteger(value.rank) || (value.rank as number) < 1
    || (value.rank as number) > totalEntries) throw new Error('Invalid leaderboard entry.');
  return { displayName: value.displayName, points: value.points, rank: value.rank as number };
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A fallback Anonymous entry does not prove an immutable name was saved. */
export function savedLeaderboardNameMatches(view: DailyNineLeaderboardView, expected: string): boolean {
  return view.ownEntry !== null && view.ownEntry.displayName === expected.trim()
    && (!view.automaticEntries || view.ownEntry.hasStoredName === true);
}
