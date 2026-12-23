'use client';
import { useEffect, useState } from 'react';
import type { DailyResultSelection } from './dailyResultNavigation';
import type { DailyResolutionResponse } from './dailyRuntimeContracts';
import { postDailyGameplayJson } from './dailyGameplayRequestController';
import { deliverSignedGameCompletion, type SignedCompletionDelivery } from './signedGameCompletionOutbox';

export function signedGameResolutionTransport(accountId: string | null, lineup?: DailyResultSelection) { return {
  path: '/api/daily/resolve',
  postJson: async (path: string, body: Record<string, unknown>) => {
    const response = await postDailyGameplayJson<DailyResolutionResponse>(path, body,
      { 'x-ib-game-protocol': 'signed-v1', 'x-expected-account-id': accountId ?? 'guest' });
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
