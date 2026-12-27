'use client';
import React, { useEffect, useRef, useState } from 'react';
import { parseNamedAccountProfile } from '../accountProfile';
import { isCommunityByline, type CommunityStatus } from '../community';

const messages = {
  unlisted: 'Unlisted. Anyone with the friend link can play.',
  pending: 'In review. Your lineup will appear in Discover once approved.',
  public: 'Public in Discover. Unlisting keeps the friend link and scores.',
  changed: 'Your name changed. Submit again for review to appear in Discover.',
  hidden: 'A moderator hid this listing. The friend link still works.',
};

/** Mounted only for a saved puzzle. Opening checks the latest state, never publishes. */
export function CommunityVisibility({ puzzleId }: { puzzleId: string }) {
  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState<CommunityStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); }, []);

  async function request(action: 'status' | 'submit' | 'unlist') {
    if (active.current || (action !== 'status' && !listing)) return;
    const controller = new AbortController();
    active.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 12000);
    setBusy(true);
    setError('');
    setListing(null);
    try {
      const response = await fetch('/api/community', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          puzzleId, action,
          ...(action !== 'status' && { revision: listing?.revision }),
          ...(action === 'submit' && { title: listing?.title, creator: listing?.creator }),
        }),
      });
      if (response.status === 409) setError('This listing changed. Check the latest details before continuing.');
      else if (response.status === 401 || response.status === 403) setError('Sign in as the creator to manage this lineup.');
      else if (response.status === 422) setError('You already have a listing with this title. Unlist it before submitting this one.');
      else if (response.status === 429) setError('You’ve reached the current limit. Try again later.');
      else {
        if (!response.ok) throw new Error();
        const next: CommunityStatus = await response.json();
        if (controller.signal.aborted || !Object.hasOwn(messages, next.state) ||
          !Number.isSafeInteger(next.revision) || typeof next.title !== 'string' ||
          (next.creator !== null && typeof next.creator !== 'string')) throw new Error();
        setListing(next);
      }
    } catch {
      setError('Couldn’t confirm the listing. Check its status before trying again.');
    } finally {
      window.clearTimeout(timer);
      active.current = null;
      setBusy(false);
    }
  }

  const canSubmit = listing?.state === 'unlisted' || listing?.state === 'changed';
  return <div className="creator-account-actions" style={{ overflowWrap: 'anywhere' }}>
    <button type="button" className="creator-account-secondary" aria-expanded={open} disabled={busy}
      onClick={() => { if (!open) void request('status'); setOpen(!open); }}>
      Community listing {open ? '−' : '+'}
    </button>
    {open && <>
      {busy && <span role="status">Checking listing…</span>}
      {error && <><span role="alert">{error}</span>
        <button type="button" className="creator-account-secondary" onClick={() => void request('status')}>Check status</button></>}
      {listing && <>
        <span role="status">{messages[listing.state]}</span>
        {canSubmit && (listing.creator ? <>
          <span><strong>{listing.title}</strong> by {listing.creator}</span>
          <small>After review, anyone can find and play this lineup in Discover under this name.</small>
          <button className="creator-account-primary" type="button" onClick={() => void request('submit')}>Submit for review</button>
        </> : <a href="/account">Set a public username in My Account to submit.</a>)}
        {listing.state !== 'hidden' && listing.state !== 'unlisted' &&
          <button className="creator-account-secondary" type="button" onClick={() => void request('unlist')}>
            {listing.state === 'pending' ? 'Withdraw submission' : 'Unlist'}
          </button>}
      </>}
    </>}
  </div>;
}

// One account-bound preview per editor, never a query on input or autosave.
export function useCommunityByline(accountId: string, enabled: boolean) {
  const [name, setName] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    let live = true;
    void fetch('/api/account/profile', { credentials: 'same-origin', cache: 'no-store',
      headers: { 'x-expected-account-id': accountId }, signal: controller.signal })
      .then(async response => response.ok ? parseNamedAccountProfile(await response.json())?.alias ?? null : null)
      .catch(() => null)
      .then(alias => { clearTimeout(timer); if (live) setName(isCommunityByline(alias) ? alias : null); });
    return () => { live = false; clearTimeout(timer); controller.abort(); };
  }, [accountId, enabled]);
  return name;
}

/** An explicit choice on the final save, never on autosave or guest import. */
export function CommunityChoice({ byline, publicListing, setPublicListing, disabled }: {
  byline: string | null | undefined; publicListing: boolean; setPublicListing: (value: boolean) => void; disabled: boolean;
}) {
  if (!byline) return <small role="status">{byline === undefined
    ? 'Checking public username…'
    : 'Unlisted. Set or check your public username in My Account to list this game.'}</small>;
  return (
    <fieldset className="custom-lineup-hint-choices" disabled={disabled}>
      <legend className="custom-lineup-step-heading">Sharing</legend>
      <div>
        <label htmlFor="lineup-visibility">Visibility</label>
        <select id="lineup-visibility" aria-describedby="visibility-note" value={publicListing ? 'public' : 'unlisted'}
          onChange={event => setPublicListing('value' in event.target && event.target.value === 'public')}>
          <option value="public">Public</option>
          <option value="unlisted">Unlisted</option>
        </select>
      </div>
      <small id="visibility-note">{publicListing
        ? <>After review, anyone can find and play your lineup in Discover under <strong>{byline}</strong>.</>
        : 'Anyone with the link can play. Your lineup stays out of Discover.'}</small>
    </fieldset>
  );
}
