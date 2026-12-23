'use client';
import { useEffect } from 'react';
import { retryPendingSignedGameCompletions } from '../signedGameCompletionOutbox';

/** Retry durable completions even when the player navigates to another page. */
export function SignedGameCompletionRecovery() {
  useEffect(() => {
    let running = false;
    function retry() {
      if (running) return;
      running = true;
      void retryPendingSignedGameCompletions().finally(() => { running = false; });
    }
    retry();
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
    };
  }, []);
  return null;
}
