import React, { useState } from 'react';
import { AccountDraftBrowserError, clearDurableGuestDraft, listDurableGuestDrafts } from '../../accountCustomDraftBrowser';

export function OtherBrowserDrafts({ currentId }: { currentId: string }) {
  const [, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const drafts = listDurableGuestDrafts().filter(d => d.id !== currentId);
  if (!drafts.length) return null;

  async function discard(id: string, title: string) {
    if (busy || !window.confirm(`Discard the browser copy of “${title}”? This cannot be undone.`)) return;
    setBusy(true);
    setError('');
    try {
      await clearDurableGuestDraft(id);
      if (listDurableGuestDrafts().some(d => d.id === id)) {
        setError('Could not discard this browser copy. Try again.');
      }
    } catch (cause) {
      setError(cause instanceof AccountDraftBrowserError && cause.kind === 'conflict'
        ? 'Close the other editing tab before discarding this draft.'
        : 'Could not discard this browser copy. Try again.');
    } finally {
      refresh(n => n + 1);
      setBusy(false);
    }
  }

  return <details>
    <summary>Other drafts on this browser</summary>
    <ul>{drafts.map(d => <li key={d.id}>
      <a href={'/create?guestDraft=' + encodeURIComponent(d.id)}>{d.title}</a>{' '}
      <button type="button" disabled={busy} onClick={() => void discard(d.id, d.title)}>
        Discard browser copy
      </button>
    </li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </details>;
}
