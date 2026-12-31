'use client';
import { validCompletions, type DiscoverCompletions } from './discoverCompletions';
import { ACCOUNT_ID, decodeAccountGameResultsPage, isValidAccountResultsCursor,
  resultRecord, type AccountGameResultsPage } from './accountGameResultsContract';

export class AccountHistoryError extends Error {
  constructor(readonly kind: 'account_changed' | 'unavailable') { super(kind); }
}
export async function readHistoryAccount(signal: AbortSignal, request: typeof fetch = fetch): Promise<string | null> {
  const response = await request('/api/account/session', { cache: 'no-store', credentials: 'same-origin', signal });
  if (!response.ok) throw new AccountHistoryError('unavailable');
  const payload: unknown = await response.json();
  if (!resultRecord(payload)) throw new AccountHistoryError('unavailable');
  if (payload.accountId === null) return null;
  if (typeof payload.accountId !== 'string' || !ACCOUNT_ID.test(payload.accountId)) throw new AccountHistoryError('unavailable');
  return payload.accountId;
}
export type HistoryPage = AccountGameResultsPage & { progress?: DiscoverCompletions | null };
export async function readAccountHistoryPage(accountId: string, cursor: string | null,
  signal: AbortSignal, request: typeof fetch = fetch): Promise<HistoryPage> {
  if (!ACCOUNT_ID.test(accountId) || (cursor !== null && !isValidAccountResultsCursor(cursor))) {
    throw new AccountHistoryError('unavailable');
  }
  const response = await request('/api/account/results' + (cursor === null ? '' : '?cursor=' + encodeURIComponent(cursor)), {
    cache: 'no-store', credentials: 'same-origin', signal, headers: { 'x-expected-account-id': accountId },
  });
  if (response.status === 401 || response.status === 409) throw new AccountHistoryError('account_changed');
  if (!response.ok) throw new AccountHistoryError('unavailable');
  const payload: unknown = await response.json();
  const page = decodeAccountGameResultsPage(payload);
  if (!page) throw new AccountHistoryError('unavailable');
  if (cursor !== null || !resultRecord(payload) || payload.progress === undefined) return page;
  const progress = payload.progress;
  if (!validCompletions(progress)) return { ...page, progress: null };
  if (progress.accountId !== accountId) throw new AccountHistoryError('account_changed');
  return { ...page, progress };
}
