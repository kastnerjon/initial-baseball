'use client';
import React, { useEffect, useRef, useState, type JSX } from 'react';
import { withAccountDraftDeadline } from '../accountCustomDraftBrowser';
import { decodeAccountProfile, parseNamedAccountProfile, type AccountProfile } from '../accountProfile';

type Status = 'loading' | 'ready' | 'saving' | 'unavailable' | 'changed';

export default function AccountProfileEditor({ accountId, email, onNamed }: { accountId: string; email: string | null; onNamed: (id: string | null) => void }): JSX.Element {
  const [alias, setAlias] = useState('');
  const [savedProfile, setSavedProfile] = useState<AccountProfile | null>(null);
  const [editing, setEditing] = useState(false);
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
    setStatus('loading'); setAlias(''); setMessage('');
    void (async () => {
      try {
        const result=await withAccountDraftDeadline(async signal=>{
          const response=await fetch('/api/account/profile',{
            credentials:'same-origin',cache:'no-store',signal,headers:{'x-expected-account-id':accountId},
          });
          if(response.status===409||response.status===401)return null;
          if(!response.ok)throw new Error();
          return {value:decodeAccountProfile(await response.json())};
        },controller.signal);
        if(controller.signal.aborted)return;
        if(!result){onNamed(null);setSavedProfile(null);setStatus('changed');return;}
        const value=result.value;
        if (!value) throw new Error();
        if (!controller.signal.aborted) {
          const named = parseNamedAccountProfile(value) !== null;
          setSavedProfile(value); setAlias(value.alias ?? ''); setStatus('ready');
          if (!named) setEditing(true);
          onNamed(named ? accountId : null);
        }
      } catch {
        if (!controller.signal.aborted) { onNamed(null); setStatus('unavailable'); }
      }
    })();
    return () => { controller.abort(); active.current?.abort(); };
  }, [accountId, reload, onNamed]);

  const named = savedProfile !== null && parseNamedAccountProfile(savedProfile) !== null;
  const draft = parseNamedAccountProfile({ alias, showAnonymous: false });
  async function save() {
    if (busy.current || status !== 'ready' || !draft) return;
    busy.current = true;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setStatus('saving'); setMessage('');
    try {
      const result=await withAccountDraftDeadline(async signal=>{
        const response=await fetch('/api/account/profile',{
          method:'POST',credentials:'same-origin',cache:'no-store',signal,
          headers:{'content-type':'application/json','x-expected-account-id':accountId},body:JSON.stringify(draft),
        });
        if(response.status===409||response.status===401)return null;
        if(!response.ok)throw new Error();
        return {saved:decodeAccountProfile(await response.json())};
      },controller.signal);
      if(controller.signal.aborted)return;
      if(!result){setAlias('');setSavedProfile(null);onNamed(null);setStatus('changed');return;}
      const saved=result.saved;
      if (!saved || saved.alias !== draft.alias || saved.showAnonymous !== draft.showAnonymous) throw new Error();
      if (!controller.signal.aborted) {
        setAlias(saved.alias ?? ''); setSavedProfile(saved);
        onNamed(accountId); setEditing(false); setStatus('ready'); setMessage('Profile saved.');
      }
    } catch {
      if (!controller.signal.aborted) {
        setAlias(''); setStatus('unavailable');
        setUncertainSave(true);
        setMessage('Could not confirm the save. Reload your profile to check.');
      }
    } finally {
      if (active.current === controller) busy.current = false;
    }
  }
  return <section className="creator-account-identity-card" aria-label="Player profile">
    <div className="creator-account-identity-heading">
      <span className="creator-account-avatar" aria-hidden="true"><svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c0-4.2 3.4-6 7.5-6s7.5 1.8 7.5 6"/></svg></span>
      <div className="creator-account-identity-text">
        <h2>{status === 'changed' ? 'Account changed' : named ? savedProfile?.alias : 'Your profile'}</h2>
        {status !== 'changed' && <p>{email ?? 'Email unavailable'}</p>}
        {status === 'ready' && named && !editing && <button className="creator-account-edit-name" type="button" onClick={() => { setEditing(true); setMessage(''); }}>Edit name</button>}
      </div>
    </div>
    {status === 'loading' ? <p role="status">Loading profile…</p> :
      status === 'changed' ? <p role="alert">Your account changed. Refresh this page before editing your profile.</p> :
      status === 'unavailable' ? <>
        <p role="alert">{message || 'Profile unavailable.'}</p>
        <button className="creator-account-secondary" type="button" onClick={() => setReload(n => n + 1)}>Reload profile</button>
      </> : (editing || !named || status === 'saving') && <form className="creator-account-name-form" onSubmit={event => { event.preventDefault(); void save(); }}>
        {!named && <p>Choose a display name to finish setting up your account.</p>}
        <label>Leaderboard name <input type="text" value={alias} maxLength={32} placeholder="Your name" required
          autoComplete="off" disabled={status === 'saving'} onChange={event => { setAlias(event.target.value); setMessage(''); }} /></label>
        <p>This name appears on account-linked leaderboards and on custom lineups you create, including past lineups. Your email stays private.</p>
        <p>Your public lineup link stays the same when you change your name. People with an old link can see your new name on public lineups.</p>
        <div className="creator-account-name-actions">
          <button className="creator-account-primary" type="submit" disabled={status === 'saving' || !draft}>{status === 'saving' ? 'Saving…' : 'Save name'}</button>
          {named && <button className="creator-account-secondary" type="button" disabled={status === 'saving'} onClick={() => { setAlias(savedProfile?.alias ?? ''); setEditing(false); setMessage(''); }}>Cancel</button>}
        </div>
      </form>}
    {message && status !== 'unavailable' && <p role="status">{message}</p>}
    {uncertainSave && <p role="status">An earlier unconfirmed save may still finish. Reload to check the latest stored settings.</p>}
  </section>;
}
