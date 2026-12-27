'use client';
import { useEffect, useState } from 'react';
import type { DailyResultSelection } from './dailyResultNavigation';
import type { DailyResolutionResponse } from './dailyRuntimeContracts';
import { postDailyGameplayJson } from './dailyGameplayRequestController';
import { deliverSignedGameCompletion, isSignedPrimaryGameToken, type SignedCompletionDelivery } from './signedGameCompletionOutbox';

export type BrowserCredentialLock = {
  request<T>(name: string, options: { mode: 'exclusive' }, task: () => Promise<T>): Promise<T>;
};
const BROWSER_CREDENTIAL_LOCK = 'initial-baseball:primary-game-browser:v1';
const FIRST_ADMISSION_TIMEOUT_MS = 15_000;

export function browserCredentialLocks(): BrowserCredentialLock | null {
  return typeof navigator === 'undefined' ? null
    : (navigator as Navigator & { locks?: BrowserCredentialLock }).locks ?? null;
}

/** Hold the same lock for both initial admission and cross-device resume.
 * Abort native fetch and body consumption before releasing the lock. */
export async function withPrimaryBrowserCredential<T>(
  task: (signal: AbortSignal) => Promise<T>, locks = browserCredentialLocks(), outer?: AbortSignal,
): Promise<T> {
  if (typeof locks?.request !== 'function') throw new Error('browser_update_required');
  return locks.request(BROWSER_CREDENTIAL_LOCK, { mode: 'exclusive' }, async () => {
    if (outer?.aborted) throw new Error('cancelled');
    const controller = new AbortController();
    const abort = () => controller.abort();
    outer?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, FIRST_ADMISSION_TIMEOUT_MS);
    try { return await task(controller.signal); }
    finally { clearTimeout(timer); outer?.removeEventListener('abort', abort); }
  });
}

export function signedGameResolutionTransport(accountId: string | null, lineup?: DailyResultSelection,
  locks: BrowserCredentialLock | null = browserCredentialLocks()) { return {
  path: '/api/daily/resolve',
  postJson: async (path: string, body: Record<string, unknown>) => {
    const post = (signal?: AbortSignal) => postDailyGameplayJson<DailyResolutionResponse>(path, body,
      { 'x-ib-game-protocol': 'signed-v1', 'x-expected-account-id': accountId ?? 'guest' }, signal);
    // One browser cookie serves every Primary lineup. The existing per-lineup
    // ownership lock cannot prevent two different first games overwriting it.
    // Hold the origin-wide lock through response consumption (Set-Cookie).
    // Already-admitted ordinary guesses never acquire this lock. New signed
    // admission requires Web Locks (owner-approved minimum browser support).
    // Never send an unlocked first action or downgrade to a legacy writer.
    const firstAction = typeof body.progressionToken === 'string'
      && !isSignedPrimaryGameToken(body.progressionToken);
    let response: DailyResolutionResponse;
    if (firstAction) {
      response = await withPrimaryBrowserCredential(post, locks);
    } else {
      response = await post();
    }
    // A late terminal response must survive a tab/session remount even if the
    // request controller intentionally suppresses its stale UI callback.
    if (response.hintBundle === null) void deliverSignedGameCompletion(response.progressionToken, undefined, undefined, lineup);
    return response;
  },
}; }

/** Freeze at the terminal response, not only after the player clicks Results.
 * Restore also retries from the durable gameplay save and outbox.
 */
export function useSignedGameCompletion(enabled: boolean, token: string, completed: boolean, lineup?: DailyResultSelection) {
  const [delivery, setDelivery] = useState<{ token: string; status: SignedCompletionDelivery } | null>(null);
  useEffect(() => {
    if (!enabled || !completed) return;
    let cancelled = false;
    const retry = () => { void deliverSignedGameCompletion(token, undefined, undefined, lineup).then(status => {
      if (!cancelled) setDelivery({ token, status });
    }); };
    retry();
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    return () => {
      cancelled = true;
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
    };
  }, [enabled, completed, token, lineup?.puzzleId, lineup?.puzzleDate, lineup?.puzzleNumber]);
  return {
    status: delivery?.token === token ? delivery.status : 'pending' as const,
    capture(response: DailyResolutionResponse) {
      if (!enabled || response.hintBundle !== null) return;
      void deliverSignedGameCompletion(response.progressionToken).then(status =>
        setDelivery({ token: response.progressionToken, status }));
    },
  };
}
