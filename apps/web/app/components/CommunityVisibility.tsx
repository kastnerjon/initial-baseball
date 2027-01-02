'use client';
import React, { useEffect, useRef, useState } from 'react';
import { parseNamedAccountProfile } from '../accountProfile';
import { isCommunityByline, type CommunityStatus } from '../community';

const messages = {
  unlisted: 'Unlisted. Anyone with the friend link can play.',
  pending: 'Your previous submission is unlisted. Publish now to appear in Discover.',
  public: 'Public in Discover. Unlisting keeps the friend link and scores.',
  changed: 'Your name changed. Publish again to appear in Discover.',
  hidden: 'Removed from Discover by an admin. Your link and scores still work.',
};

/** Mounted only for a saved puzzle. Opening checks the latest state, never publishes. */
export function CommunityVisibility({ puzzleId, onManage, management, listingEnabled=true, onListed, onOwnerLost }: {
  puzzleId: string; onManage?: () => void; management?: React.ReactNode; listingEnabled?: boolean;
  onListed?: (listed: boolean | undefined) => void; onOwnerLost?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [listing, setListing] = useState<CommunityStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);

  async function request(action: 'status' | 'publish' | 'unlist') {
    if (active.current || (action !== 'status' && !listing)) return;
    const controller = new AbortController();
    let listed: boolean | undefined;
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
          ...(action === 'publish' && { title: listing?.title, creator: listing?.creator }),
        }),
      });
      // Only an explicit moderation response is distinct from loss of access.
      // Parsing a truncated denial must never leave the private report open.
      const blocked = response.status === 403 && (await response.json().catch(() => null))?.error === 'blocked';
      if (active.current !== controller) return;
      if (blocked) setError(messages.hidden);
      else if (onOwnerLost && [401,403,404].includes(response.status)) onOwnerLost();
      else if (controller.signal.aborted) throw new Error();
      else if (response.status === 409) setError('This listing changed. Check the latest details before continuing.');
      else if (response.status === 401 || response.status === 403) setError('Sign in as the creator to manage this lineup.');
      else if (response.status === 422) setError('You already have a listing with this title. Unlist it before publishing this one.');
      else if (response.status === 429) setError('Listing limit reached. Try again later.');
      else {
        if (!response.ok) throw new Error();
        const next: CommunityStatus = await response.json();
        if (controller.signal.aborted || !Object.hasOwn(messages, next.state) ||
          !Number.isSafeInteger(next.revision) || typeof next.title !== 'string' ||
          (next.creator !== null && typeof next.creator !== 'string')) throw new Error();
        setListing(next);
        listed = next.state === 'public';
      }
    } catch {
      setError('Couldn’t confirm the listing. Check its status before trying again.');
    } finally {
      window.clearTimeout(timer);
      // A conflict or lost acknowledgement invalidates the report's old visibility label.
      if (active.current === controller) onListed?.(listed);
      active.current = null;
      setBusy(false);
    }
  }

  const canPublish = listing?.state === 'pending' || listing?.state === 'unlisted' || listing?.state === 'changed';
  return <div className="creator-account-actions" style={{ overflowWrap: 'anywhere' }}>
    <button type="button" className="creator-account-secondary" aria-expanded={open} disabled={busy}
      onClick={() => { if (!open) { onManage?.(); if (listingEnabled) void request('status'); } setOpen(!open); }}>
      {management ? 'Manage' : 'Community listing'} <span>{open ? '−' : '+'}</span>
    </button>
    {open && <>
      {busy && <span role="status">Checking listing…</span>}
      {error && <><span role="alert">{error}</span>
        <button type="button" className="creator-account-secondary" onClick={() => void request('status')}>Check status</button></>}
      {listing && <div className={management && listing.state==='public'?'creator-public-controls':'creator-account-actions'}>
        <span role="status">{management && listing.state==='public'
          ? <><strong>Public in Discover</strong><small>Unlisting keeps the friend link active.</small></>
          : messages[listing.state]}</span>
        {canPublish && (listing.creator ? <>
          <span><strong>{listing.title}</strong> by {listing.creator}</span>
          <small>Publishing immediately lists this lineup in Discover under this name. Your name links to all your public lineups, even after a name change.</small>
          <button className="creator-account-primary" type="button" onClick={() => void request('publish')}>Publish now</button>
        </> : <a href="/account">Set a public username in My Account to publish.</a>)}
        {listing.state !== 'hidden' && listing.state !== 'unlisted' &&
          <button className="creator-account-secondary" type="button" onClick={() => void request('unlist')}>
            {listing.state === 'pending' ? 'Withdraw submission' : 'Unlist'}
          </button>}
      </div>}
      {!busy && management}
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
        ? <>Saving immediately lists your lineup in Discover under <strong>{byline}</strong>. Your name links to all your public lineups, even after a name change.</>
        : 'Anyone with the link can play. Your lineup stays out of Discover.'}</small>
    </fieldset>
  );
}
