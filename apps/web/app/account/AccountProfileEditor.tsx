'use client';
import React, { useEffect, useRef, useState, type JSX } from 'react';
import { decodeAccountProfile, parseAccountProfile } from '../accountProfile';

type Status = 'loading' | 'ready' | 'saving' | 'unavailable' | 'changed';

export default function AccountProfileEditor({ accountId }: { accountId: string }): JSX.Element {
  const [alias, setAlias] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [status, setStatus] = useState<Status>('loading');
  const [message, setMessage] = useState('');
  const [uncertainSave, setUncertainSave] = useState(false);
  const [reload, setReload] = useState(0);
  const active = useRef<AbortController | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    active.current = controller;
    busy.current = false;
    setStatus('loading'); setAlias(''); setAnonymous(false); setMessage('');
    void (async () => {
      try {
        const response = await fetch('/api/account/profile', {
          credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
          headers: { 'x-expected-account-id': accountId },
        });
        if (controller.signal.aborted) return;
        if (response.status === 409 || response.status === 401) { setStatus('changed'); return; }
        if (!response.ok) throw new Error();
        const value = decodeAccountProfile(await response.json());
        if (!value) throw new Error();
        if (!controller.signal.aborted) {
          setAlias(value.alias ?? ''); setAnonymous(value.showAnonymous); setStatus('ready');
        }
      } catch {
        if (!controller.signal.aborted) setStatus('unavailable');
      }
    })();
    return () => { controller.abort(); active.current?.abort(); };
  }, [accountId, reload]);

  const draft = parseAccountProfile({ alias: alias.trim() === '' ? null : alias, showAnonymous: anonymous });
  async function save() {
    if (busy.current || status !== 'ready' || !draft) return;
    busy.current = true;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setStatus('saving'); setMessage('');
    try {
      const response = await fetch('/api/account/profile', {
        method: 'POST', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        headers: { 'content-type': 'application/json', 'x-expected-account-id': accountId },
        body: JSON.stringify(draft),
      });
      if (controller.signal.aborted) return;
      if (response.status === 409 || response.status === 401) {
        setAlias(''); setAnonymous(false); setStatus('changed'); return;
      }
      if (!response.ok) throw new Error();
      const saved = decodeAccountProfile(await response.json());
      if (!saved || saved.alias !== draft.alias || saved.showAnonymous !== draft.showAnonymous) throw new Error();
      if (!controller.signal.aborted) {
        setAlias(saved.alias ?? ''); setAnonymous(saved.showAnonymous);
        setStatus('ready'); setMessage('Profile saved.');
      }
    } catch {
      if (!controller.signal.aborted) {
        setAlias(''); setAnonymous(false); setStatus('unavailable');
        setUncertainSave(true);
        setMessage('Could not confirm the save. Reload your profile to check.');
      }
    } finally {
      if (active.current === controller) busy.current = false;
    }
  }
  return <section className="creator-account-profile" aria-label="Player profile">
    <h2>Player profile</h2>
    {status === 'loading' ? <p role="status">Loading profile…</p> :
      status === 'changed' ? <p role="alert">Your account changed. Refresh this page before editing your profile.</p> :
      status === 'unavailable' ? <>
        <p role="alert">{message || 'Profile unavailable.'}</p>
        <button className="creator-account-secondary" type="button" onClick={() => setReload(n => n + 1)}>Reload profile</button>
      </> : <form onSubmit={event => { event.preventDefault(); void save(); }}>
        <p>Choose a nickname, not your email address. This sets your display preference for future account-linked leaderboards. Scores are not linked to your account yet.</p>
        <label>Nickname <input type="text" value={alias} maxLength={32} placeholder="Anonymous"
          autoComplete="off" disabled={status === 'saving'} onChange={event => { setAlias(event.target.value); setMessage(''); }} /></label>
        <label className="creator-account-anonymous">
          <input type="checkbox" checked={anonymous} disabled={status === 'saving'}
            onChange={event => { setAnonymous(event.target.checked); setMessage(''); }} />
          Show as Anonymous
        </label>
        <button className="creator-account-primary" type="submit" disabled={status === 'saving' || !draft}>
          {status === 'saving' ? 'Saving…' : 'Save profile'}
        </button>
        {message && <p role="status">{message}</p>}
        {uncertainSave && <p role="status">An earlier unconfirmed save may still finish. Reload to check the latest stored settings.</p>}
      </form>}
  </section>;
}
