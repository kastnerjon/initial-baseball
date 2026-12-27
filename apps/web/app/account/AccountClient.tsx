'use client';
import React, { useEffect, useState, type JSX } from 'react';
import { takeCustomReturn } from '../customAccountReturn';
import AccountProfileEditor from './AccountProfileEditor';
import { importGuestAccountDraft, withAccountDraftDeadline } from '../accountCustomDraftBrowser';
type AccountIdentity = { accountId: string; email: string | null };
function parseIdentity(value: unknown): AccountIdentity | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid session');
  const { accountId, email } = value as Record<string, unknown>;
  if (accountId === null && email === null) return null;
  if (typeof accountId !== 'string' || !accountId || (email !== null && typeof email !== 'string')) throw new Error('Invalid session');
  return { accountId, email };
}
function AccountActionIcon({kind}:{kind:'results'|'creations'|'signout'}) {
  return <svg aria-hidden="true" focusable="false" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    {kind === 'results' ? <path d="M4 19V12M10 19V8M16 19V4M3 20h18"/> : kind === 'creations'
      ? <path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>
      : <path d="M11 4H5v16h6M10 12h11m-4-4 4 4-4 4"/>}
  </svg>;
}

const PROVIDER_LABELS = {
  google: 'Continue with Google',
  azure: 'Continue with Microsoft',
  'custom:yahoo': 'Continue with Yahoo',
} as const;

export default function AccountClient({ status, emailOtpEnabled = false, oauthProviders = ['google'], profileEnabled = false, accountResultsEnabled = false, cloudDraftsEnabled = false }: {
  status?: string | undefined;
  emailOtpEnabled?: boolean;
  profileEnabled?: boolean;
  accountResultsEnabled?: boolean;
  cloudDraftsEnabled?: boolean;
  oauthProviders?: ReadonlyArray<keyof typeof PROVIDER_LABELS>;
}): JSX.Element {
  const [identity, setIdentity] = useState<AccountIdentity | null>(null);
  const [namedAccount, setNamedAccount] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [retry, setRetry] = useState(0);
  const [importError,setImportError]=useState(false);
  useEffect(() => {
    let active: AbortController | undefined;
    function refresh() {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      // Hide private UI until verification; preserve the draft only for the same account.
      setChecking(true); setUnavailable(false);
      void withAccountDraftDeadline(async signal=>{
        const response=await fetch('/api/account/session?view=identity', { credentials: 'same-origin', cache: 'no-store', signal });
        if(!response.ok)throw new Error('Unavailable');
        return await response.json();
      },controller.signal)
        .then(value => {
          const verified = parseIdentity(value);
          if (!controller.signal.aborted) {
            setIdentity(verified);
            if (!verified) setNamedAccount(null);
            setChecking(false);
          }
        }).catch(() => {
          if (!controller.signal.aborted) { setIdentity(null); setNamedAccount(null); setUnavailable(true); setChecking(false); }
        });
    }
    function visible() {
      if (document.visibilityState === 'visible') refresh();
      else { active?.abort(); setChecking(true); }
    }
    function restored(event: PageTransitionEvent) { if (event.persisted) refresh(); }
    refresh();
    function hide() { active?.abort(); setChecking(true); }
    function focus() { if (document.visibilityState === 'visible') refresh(); }
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pageshow', restored);
    window.addEventListener('pagehide', hide);
    window.addEventListener('focus', focus);
    return () => {
      active?.abort();
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pageshow', restored);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('focus', focus);
    };
  }, [retry]);
  const verifiedId=identity?.accountId??null;
  const [lineup, setLineup] = useState<{owner:string; path:string; expires:number} | null>(null);
  useEffect(() => {
    if (!verifiedId) { setLineup(null); return; }
    const intent = takeCustomReturn();
    setLineup(intent ? {...intent, owner:verifiedId} : null);
  }, [verifiedId]);
  useEffect(() => {
    if (!lineup) return;
    const timer = window.setTimeout(() => setLineup(null), Math.max(0, lineup.expires - Date.now()));
    return () => window.clearTimeout(timer);
  }, [lineup]);
  useEffect(()=>{
    if(!cloudDraftsEnabled||checking||verifiedId===null)return;
    const c=new AbortController();setImportError(false);
    void importGuestAccountDraft(verifiedId,c.signal).catch(()=>{if(!c.signal.aborted)setImportError(true);});
    return()=>c.abort();
  },[cloudDraftsEnabled,checking,verifiedId]);
  return <main className="creator-account-page">
    <header className="creator-account-masthead"><h1>My Account</h1></header>
    <div className="creator-account-content">
      {emailOtpEnabled && status === 'sent' && <p>If the address is eligible, a sign-in code has been sent. Enter it below.</p>}
      {status === 'invalid' && <p>That sign-in attempt could not be verified. Please try again.</p>}
      {status === 'unavailable' && <p>Sign-in is temporarily unavailable. Please try again later.</p>}
      {checking && <p role="status">Checking account…</p>}
      {unavailable && !checking && <div className="creator-account-retry"><p role="alert">Could not verify your account.</p><button className="creator-account-secondary" type="button" onClick={() => setRetry(n => n + 1)}>Try again</button></div>}
      {identity ? <div className="creator-account-dashboard" hidden={checking} inert={checking}>
        {profileEnabled ? <AccountProfileEditor key={identity.accountId} accountId={identity.accountId} email={identity.email} onNamed={setNamedAccount} />
          : <section className="creator-account-identity-card"><strong>Signed in as</strong><p>{identity.email ?? 'Email unavailable'}</p></section>}
        {importError&&<p role="alert">Your draft could not be synced. Close any other tab editing it, then retry from My Creations. If the draft changed elsewhere, choose the browser copy you want to import.</p>}
        <div className="creator-account-menu">
          {(!profileEnabled || namedAccount === identity.accountId) && <>
            {lineup && lineup.owner === verifiedId && <a className="creator-account-menu-row" href={lineup.path}>
              <span>Back to Custom Lineup<small>Guest progress stays on this device.</small></span><span aria-hidden="true">›</span>
            </a>}
            <a className="creator-account-menu-row" href="/results"><AccountActionIcon kind="results"/><span>{accountResultsEnabled ? 'My Games' : 'My Games (this device)'}</span><span aria-hidden="true">›</span></a>
            <a className="creator-account-menu-row" href="/account/creations"><AccountActionIcon kind="creations"/><span>My Creations<small>Saved lineups and drafts</small></span><span aria-hidden="true">›</span></a>
          </>}
          <form method="post" action="/api/account/auth/signout"><button className="creator-account-menu-row" type="submit"><AccountActionIcon kind="signout"/><span>Sign out</span><span aria-hidden="true">›</span></button></form>
        </div>
      </div> : !checking && !unavailable && <>
        <p><a className="creator-account-menu-row" href="/results">My Games <span aria-hidden="true">›</span></a></p>
        <p>Sign in to save and share a Custom Lineup. You can still play Daily Nine and issued Custom games as a guest.</p>
        <form method="post" action="/api/account/auth/start">
          {oauthProviders.map(provider => <button key={provider} className="creator-account-primary" name="provider" value={provider} type="submit">{PROVIDER_LABELS[provider]}</button>)}
        </form>
        <a className="creator-account-secondary" href="/results">My Results (this device)</a>
        {emailOtpEnabled && <section className="creator-account-email" aria-label="Sign in with email">
          <h2>Or sign in with email</h2>
          <form method="post" action="/api/account/auth/start">
            <input type="hidden" name="provider" value="email" />
            <label>Email <input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
            <button className="creator-account-secondary" type="submit">Send code</button>
          </form>
          <form method="post" action="/api/account/auth/verify">
            <label>Email <input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
            <label>Six-digit code <input name="token" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required /></label>
            <button className="creator-account-primary" type="submit">Verify code</button>
          </form>
        </section>}
      </>}
    </div>
  </main>;
}
