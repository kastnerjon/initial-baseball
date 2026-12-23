'use client';
import React, { useEffect, useState, type JSX } from 'react';
import AccountProfileEditor from './AccountProfileEditor';

const PROVIDER_LABELS = {
  google: 'Continue with Google',
  azure: 'Continue with Microsoft',
  'custom:yahoo': 'Continue with Yahoo',
} as const;

export default function AccountClient({ status, emailOtpEnabled = false, oauthProviders = ['google'], profileEnabled = false, accountResultsEnabled = false }: {
  status?: string | undefined;
  emailOtpEnabled?: boolean;
  profileEnabled?: boolean;
  accountResultsEnabled?: boolean;
  oauthProviders?: ReadonlyArray<keyof typeof PROVIDER_LABELS>;
}): JSX.Element {
  const [accountId, setAccountId] = useState<string | null | undefined>();
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    let active: AbortController | undefined;
    function refresh() {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      // Hide private UI until verification; preserve the draft only for the same account.
      setChecking(true);
      void fetch('/api/account/session', { cache: 'no-store', signal: controller.signal })
        .then(response => response.ok ? response.json() : { accountId: null })
        .then(value => {
          if (!controller.signal.aborted) {
            const id = (value as { accountId?: unknown }).accountId;
            setAccountId(typeof id === 'string' && id ? id : null);
            setChecking(false);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) { setAccountId(null); setChecking(false); }
        });
    }
    function visible() {
      if (document.visibilityState === 'visible') refresh();
      else { active?.abort(); setChecking(true); }
    }
    function restored(event: PageTransitionEvent) { if (event.persisted) refresh(); }
    refresh();
    if (profileEnabled) {
      document.addEventListener('visibilitychange', visible);
      window.addEventListener('pageshow', restored);
    }
    return () => {
      active?.abort();
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pageshow', restored);
    };
  }, [profileEnabled]);
  return <main className="creator-account-page">
    <header className="creator-account-masthead"><h1>My Account</h1></header>
    <div className="creator-account-content">
      {emailOtpEnabled && status === 'sent' && <p>If the address is eligible, a sign-in code has been sent. Enter it below.</p>}
      {status === 'invalid' && <p>That sign-in attempt could not be verified. Please try again.</p>}
      {status === 'unavailable' && <p>Sign-in is temporarily unavailable. Please try again later.</p>}
      {checking && <p role="status">Checking account…</p>}
      {accountId ? <>
        {!checking && <p>Signed in. View your saved lineups and results.</p>}
        {profileEnabled && <div hidden={checking} inert={checking}>
          <AccountProfileEditor key={accountId} accountId={accountId} />
        </div>}
        {!checking && <div className="creator-account-actions">
          <a className="creator-account-primary" href="/account/creations">My Creations</a>
          <a className="creator-account-secondary" href="/results">{accountResultsEnabled ? 'My Results & Stats' : 'My Results (this device)'}</a>
          <a className="creator-account-secondary" href="/create">Return to Custom Lineup draft</a>
          <form method="post" action="/api/account/auth/signout"><button className="creator-account-secondary" type="submit">Sign out</button></form>
        </div>}
      </> : !checking && <>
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
