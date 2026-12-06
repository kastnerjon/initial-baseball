'use client';
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';

type Approval = { puzzleDate: string; puzzleId: string; expectedRevision: number; digest: string };

export function ConfirmSeal({ approval }: { approval: Approval }) {
  const router = useRouter();
  const [state, setState] = useState<'ready' | 'saving' | 'unknown' | 'saved'>('ready');
  async function confirm() {
    setState('saving');
    try {
      const response = await fetch('/admin/daily/original-primary/seal', {
        method: 'POST', redirect: 'error', credentials: 'same-origin', cache: 'no-store',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'seal', ...approval }),
      });
      const result = await response.json();
      if (!response.ok || result.puzzleId !== approval.puzzleId ||
          !['existing', 'created'].includes(result.status)) throw new Error();
      setState('saved');
      router.refresh();
    } catch { setState('unknown'); }
  }
  if (state === 'saved') return <p role="status">Permanent lineup verified. It opens automatically on its Pacific date.</p>;
  return <div>
    <p>This permanently locks the players, clues and scoring identity for {approval.puzzleDate}, revision {approval.expectedRevision}.</p>
    <button type="button" disabled={state === 'saving'} onClick={confirm}>Lock and release on schedule</button>
    {state === 'unknown' && <p role="alert">Could not verify the lock. Retry this approval or reload to check the current revision.</p>}
  </div>;
}
