'use client';
import { CreatorAttributionEditor } from './CreatorAttributionEditor';
import React, { useEffect, useRef, useState, type JSX } from 'react';
import { parseCustomLineupTitle } from '@initial-baseball/shared';
import { parseAccountDraftSummaries, type AccountDraftSummary } from '../../accountCustomDraft';
import { importGuestAccountDraft, verifyDraftSession, listDraftRecoveries, listDurableGuestDrafts, withAccountDraftDeadline, type DraftRecoverySummary } from '../../accountCustomDraftBrowser';
import { CUSTOM_LINEUP_DRAFT_KEY, readCustomLineupDraftSummary } from '../../admin/custom-nine/customLineupDraftSession';
import { creationShareUrl } from '../../customLineupShareUrl';
export { creationShareUrl } from '../../customLineupShareUrl';

type Creation = Readonly<{ puzzleId: string; title: string; issuedAt: string; plays?:number; average?:number|null }>;
type CreationsPage = Readonly<{
  creations: readonly Creation[]; nextCursor: string | null; accountScope: string;
}>;
type CopyStatus = Readonly<{ id: string; ok: boolean }> | null;
const ID = /^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isCreation(value: unknown): value is Creation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return typeof v.puzzleId === 'string' && ID.test(v.puzzleId)
    && typeof v.title === 'string' && parseCustomLineupTitle(v.title).ok
    && typeof v.issuedAt === 'string' && !Number.isNaN(Date.parse(v.issuedAt));
}

export function parseCreationsPage(value: unknown): CreationsPage | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const payload = value as Record<string, unknown>;
  if (typeof payload.accountScope !== 'string' || !/^[0-9a-f]{64}$/.test(payload.accountScope)) return null;
  if (!Array.isArray(payload.creations) || payload.creations.length > 40
    || !payload.creations.every(isCreation)) return null;
  if (payload.nextCursor !== null
    && (typeof payload.nextCursor !== 'string' || payload.nextCursor.length < 1
      || payload.nextCursor.length > 128 || payload.creations.length !== 40)) return null;
  if (new Set(payload.creations.map((item: Creation) => item.puzzleId)).size
    !== payload.creations.length) return null;
  return { creations: payload.creations, nextCursor: payload.nextCursor, accountScope: payload.accountScope };
}

/** Never join pages observed under different verified account sessions. */
export function appendCreationsPage(
  previous: readonly Creation[], accountScope: string | null, next: CreationsPage,
): readonly Creation[] | null {
  if (accountScope === null || accountScope !== next.accountScope) return null;
  const seen = new Set(previous.map(item => item.puzzleId));
  return [...previous, ...next.creations.filter(item => !seen.has(item.puzzleId))];
}

/** Safe, metadata-only row, also independently rendered in privacy regression tests. */
export function CreationRow({ accountScope, creation, copyStatus, onCopy, attributionEnabled }: {
  accountScope?: string | null; creation: Creation; copyStatus: CopyStatus; onCopy: (id: string) => void; attributionEnabled?: boolean;
}): JSX.Element {
  const [sharing,setSharing]=useState(false);
  if(accountScope)return <li>
    <a className="ib-line" href={'/account/creations/'+creation.puzzleId}>
      <span><strong>{creation.title}</strong>
        <time dateTime={creation.issuedAt}>{new Date(creation.issuedAt).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}</time>
      </span>
      <span>{typeof creation.plays==='number'?creation.plays:'—'}</span>
      <span>{typeof creation.average==='number'?creation.average.toFixed(1):'—'}</span>
      <span aria-hidden="true">›</span>
    </a>
  </li>;
  return <li className="creator-account-creation">
    <div className="creator-account-creation-heading">
      <strong>{creation.title}</strong>
      <time dateTime={creation.issuedAt}>{new Date(creation.issuedAt).toLocaleDateString()}</time>
    </div>
    <div className="creator-account-creation-actions">
      <a className="creator-account-secondary" href={'/custom/' + encodeURIComponent(creation.puzzleId)}>Open friend link</a>
      <button className="creator-account-primary" type="button" onClick={() => onCopy(creation.puzzleId)}>
        Copy friend link
      </button>
    </div>
    {attributionEnabled&&<>
      <button className="creator-account-secondary" type="button" aria-expanded={sharing} onClick={()=>setSharing(!sharing)}>Sharing settings</button>
      {sharing&&<CreatorAttributionEditor puzzleId={creation.puzzleId}/>}
    </>}
    {copyStatus?.id === creation.puzzleId ? (
      <span role="status">{copyStatus.ok
        ? ' Link copied.' : ' Copy unavailable; open the friend link and copy its address.'}</span>
    ) : null}
  </li>;
}

export default function MyCreationsClient({publicBrowse=false,initialTab='saved',reportsEnabled=true,attributionEnabled=false,cloudDraftsEnabled=false}:{publicBrowse?:boolean;initialTab?:'saved'|'drafts';reportsEnabled?:boolean;attributionEnabled?:boolean;cloudDraftsEnabled?:boolean}={}): JSX.Element {
  const [creations, setCreations] = useState<readonly Creation[] | null>(null);
  const [oldestFirst,setOldestFirst]=useState(false);
  const [tab, setTab] = useState<'saved' | 'drafts'>(initialTab);
  function selectTab(next: 'saved' | 'drafts') {
    const url = new URL(window.location.href);
    if (next === 'drafts') url.searchParams.set('tab', next);
    else url.searchParams.delete('tab');
    window.history.replaceState(null, '', url);
    setTab(next);
  }
  const searchField = useRef<HTMLInputElement>(null);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [searchError, setSearchError] = useState(false);
  const [draft, setDraft] = useState<ReturnType<typeof readCustomLineupDraftSummary>>(null);
  const [accountDrafts,setAccountDrafts]=useState<AccountDraftSummary[]>([]);
  const [localRecoveries,setLocalRecoveries]=useState<DraftRecoverySummary[]>([]);
  const [guestCopies,setGuestCopies]=useState<ReturnType<typeof listDurableGuestDrafts>>([]);
  const [draftOwner,setDraftOwner]=useState<string|null>(null);
  const [discardConfirm,setDiscardConfirm]=useState<string|null>(null);
  const [discardBusy,setDiscardBusy]=useState(false);
  const [discardError,setDiscardError]=useState(false);
  const discardController=useRef<AbortController|null>(null);
  const [importError,setImportError]=useState(false);
  const [draftUnavailable,setDraftUnavailable]=useState(false);
  const [checking, setChecking] = useState(true);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<'sign-in' | 'unavailable' | 'account-changed' | null>(null);
  const [accountScope, setAccountScope] = useState<string | null>(null);
  const [olderError, setOlderError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [copyStatus, setCopyStatus] = useState<CopyStatus>(null);
  const olderController = useRef<AbortController | null>(null);

  async function copyFriendLink(puzzleId: string): Promise<void> {
    const browser = globalThis as typeof globalThis & {
      location?: { origin: string };
      navigator?: { clipboard?: { writeText(value: string): Promise<void> } };
    };
    const url = creationShareUrl(puzzleId, browser.location?.origin ?? '');
    if (!url || !browser.navigator?.clipboard?.writeText) {
      setCopyStatus({ id: puzzleId, ok: false });
      return;
    }
    try {
      await browser.navigator.clipboard.writeText(url);
      setCopyStatus({ id: puzzleId, ok: true });
    } catch {
      setCopyStatus({ id: puzzleId, ok: false });
    }
  }

  useEffect(() => {
    let active: AbortController | null = null;
    function hide() {
      active?.abort(); olderController.current?.abort(); discardController.current?.abort();
      setChecking(true); setLoadingMore(false); setOlderError(false); setCopyStatus(null);
      setNextCursor(null); setError(null); setDraft(null);setDraftUnavailable(false);setAccountDrafts([]);setLocalRecoveries([]);setGuestCopies([]);setImportError(false);setDraftOwner(null);setDiscardConfirm(null);setDiscardBusy(false);setDiscardError(false);
    }
    function refresh() {
      hide();
      if (document.visibilityState === 'hidden') return;
      const controller = new AbortController();
      active = controller;
      const params = new URLSearchParams();
      if (search) params.set('q', search);
      void (async()=>{
        try{
          let expectedAccount:string|null=null;
          if(cloudDraftsEnabled){
            expectedAccount=await verifyDraftSession(controller.signal);
            if(controller.signal.aborted)return;
            if(expectedAccount===null){setCreations(null);setAccountScope(null);setError('sign-in');setChecking(false);return;}
            try{await importGuestAccountDraft(expectedAccount,controller.signal);}
            catch{if(!controller.signal.aborted)setImportError(true);}
            if(controller.signal.aborted)return;
          }
          const pageResult=await withAccountDraftDeadline(async signal=>{
            const response=await fetch('/api/account/creations'+(search?'?'+params.toString():''),{credentials:'same-origin',cache:'no-store',signal,...(expectedAccount?{headers:{'x-expected-account-id':expectedAccount}}:{})});
            if(response.status===409)return {changed:true as const};
            if(response.status===401)return null;
            if(!response.ok)throw new Error('unavailable');
            return {changed:false as const,page:parseCreationsPage(await response.json())};
          },controller.signal);
          if(controller.signal.aborted)return;
          if(!pageResult||pageResult.changed){setCreations(null);setAccountScope(null);setError(pageResult?'account-changed':'sign-in');setChecking(false);return;}
          const page=pageResult.page;
          if(!page)throw new Error('invalid response');
          if(cloudDraftsEnabled&&expectedAccount){
            try{
            const draftResult=await withAccountDraftDeadline(async signal=>{
              const draftResponse=await fetch('/api/account/drafts',{credentials:'same-origin',cache:'no-store',signal,
                headers:{'x-expected-account-id':expectedAccount!}});
              if(draftResponse.status===401||draftResponse.status===409)return null;
              if(!draftResponse.ok)throw new Error('draft unavailable');
              return {drafts:parseAccountDraftSummaries(await draftResponse.json())};
            },controller.signal);
            if(controller.signal.aborted)return;
            if(!draftResult){setCreations(null);setAccountScope(null);setError('account-changed');setChecking(false);return;}
            const drafts=draftResult.drafts;
            if(!drafts)throw new Error('invalid draft response');
            if(drafts.accountScope!==page.accountScope){if(!controller.signal.aborted){setCreations(null);setAccountScope(null);setError('account-changed');setChecking(false);}return;}
            if(!controller.signal.aborted){setAccountDrafts(drafts.drafts);setDraftOwner(expectedAccount);setLocalRecoveries(listDraftRecoveries(expectedAccount));}
            }catch{if(!controller.signal.aborted){setDraftUnavailable(true);setLocalRecoveries(listDraftRecoveries(expectedAccount));}}
          }
          if(!controller.signal.aborted){
            if(!cloudDraftsEnabled)try{
              const storage=(globalThis as unknown as {sessionStorage?:{getItem(key:string):string|null}}).sessionStorage;
              setDraft(readCustomLineupDraftSummary(storage?.getItem(CUSTOM_LINEUP_DRAFT_KEY)??null));
            }catch{/* Browser storage is optional. */}
            if(cloudDraftsEnabled)setGuestCopies(listDurableGuestDrafts());
            setCreations(page.creations);setAccountScope(page.accountScope);setNextCursor(page.nextCursor);setChecking(false);
          }
        }catch{if(!controller.signal.aborted){setCreations(null);setAccountScope(null);setError('unavailable');setChecking(false);}}
      })();
    }
    function visible() { if (document.visibilityState === 'visible') refresh(); else hide(); }
    function restored(event: PageTransitionEvent) { if (event.persisted) refresh(); }
    function focus() { if (document.visibilityState === 'visible') refresh(); }
    refresh();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', focus);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restored);
    return () => {
      active?.abort(); olderController.current?.abort(); discardController.current?.abort();
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', focus);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restored);
    };
  }, [search,cloudDraftsEnabled]);

  async function loadOlder(): Promise<void> {
    if (checking || !nextCursor || !creations || loadingMore) return;
    const controller = new AbortController();
    olderController.current?.abort();
    olderController.current = controller;
    setLoadingMore(true);
    setOlderError(false);
    try {
      const params = new URLSearchParams({ cursor: nextCursor });
      if (search) params.set('q', search);
      const result = await withAccountDraftDeadline(async signal=>{
        const response=await fetch('/api/account/creations?' + params.toString(), {credentials:'same-origin',cache:'no-store',signal});
        if(response.status===401)return null;
        if(!response.ok)throw new Error('unavailable');
        const page=parseCreationsPage(await response.json());
        if(!page)throw new Error('invalid response');
        return page;
      },controller.signal);
      if (result===null) {
        if (!controller.signal.aborted) {
          setCreations(null);
          setNextCursor(null);
          setError('sign-in');
        }
        return;
      }
      if (!controller.signal.aborted) {
        const page=result;
        const appended = appendCreationsPage(creations, accountScope, page);
        if (appended === null) {
          setCreations(null);
          setNextCursor(null);
          setAccountScope(null);
          setCopyStatus(null);
          setError('account-changed');
          return;
        }
        setCreations(appended);
        setNextCursor(page.nextCursor);
      }
    } catch {
      if (!controller.signal.aborted) setOlderError(true);
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }

  async function discard(item:AccountDraftSummary){
    if(!draftOwner||checking||discardBusy||discardConfirm!==item.id)return;
    const c=new AbortController();discardController.current?.abort();discardController.current=c;
    setDiscardBusy(true);setDiscardError(false);
    try{
      const result=await withAccountDraftDeadline(async signal=>{
        const response=await fetch('/api/account/drafts',{method:'POST',credentials:'same-origin',cache:'no-store',signal,
          headers:{'content-type':'application/json','x-expected-account-id':draftOwner},
          body:JSON.stringify({action:'discard',id:item.id,revision:item.revision})});
        if(!response.ok){const failure=await response.json() as {error?:unknown};
          if(response.status===401||failure.error==='account_changed')return null;
          throw new Error('Discard unavailable');}
        return await response.json() as {kind?:unknown};
      },c.signal);
      if(c.signal.aborted)return;
      if(!result){setError('account-changed');setAccountDrafts([]);setDraftOwner(null);return;}
      if(result.kind!=='discarded')throw new Error('Discard unavailable');
      if(!c.signal.aborted){setAccountDrafts(items=>items.filter(d=>d.id!==item.id));setDiscardConfirm(null);}
    }catch{if(!c.signal.aborted)setDiscardError(true);}
    finally{if(!c.signal.aborted)setDiscardBusy(false);}
  }
  const visibleDraft = draft && (!search || draft.title.toLowerCase().includes(search.toLowerCase())) ? draft : null;
  const visibleAccountDrafts=accountDrafts.filter(item=>!search||item.title.toLowerCase().includes(search.toLowerCase()));
  const visibleRecoveries=localRecoveries.filter(item=>!search||item.title.toLowerCase().includes(search.toLowerCase()));
  const visibleGuestCopies=guestCopies.filter(item=>!search||item.title.toLowerCase().includes(search.toLowerCase()));
  function submitSearch(value: string) {
    const next = value.trim();
    if (next.length > 120 || Array.from(next).length > 60 || /[\u0000-\u001f\u007f*]/u.test(next)) { setSearchError(true); return; }
    setSearchError(false);
    if (next === search) return;
    olderController.current?.abort(); discardController.current?.abort(); setChecking(true); setCreations(null); setCopyStatus(null); setNextCursor(null); setError(null); setSearch(next);
  }
  return <main className="creator-account-page creator-account-creations-page">
    <header className="creator-account-masthead"><h1>My Creations</h1></header>
    <div className="creator-account-content creator-account-library ib-book">
      <header>
        <div className="ib-between"><a href="/account">‹ My Account</a>
          <a className="ib-action" href={cloudDraftsEnabled?"/create?new=1":"/create"}>{cloudDraftsEnabled?"+ New lineup":"Open builder"}</a>
        </div>
        {publicBrowse && <a className="discover-reset" href="/archive?tab=mine">View my public lineups ›</a>}
      </header>
      <div className="creator-account-tabs" role="group" aria-label="Lineup status">
        <button type="button" aria-pressed={tab === 'saved'} onClick={() => selectTab('saved')}>Saved{!checking&&!error&&creations?' ('+creations.length+(nextCursor?'+':'')+')':''}</button>
        <button type="button" aria-pressed={tab === 'drafts'} onClick={() => selectTab('drafts')}>Drafts{!checking&&error===null?(cloudDraftsEnabled&&accountDrafts.length?' ('+accountDrafts.length+')':draft?' (1)':''):''}</button>
      </div>
      <form className="creator-account-search" role="search" onSubmit={event => { event.preventDefault(); submitSearch(searchInput); }}>
        {searchInput && <button type="button" aria-label="Clear search" onClick={() => {
          setSearchInput(''); submitSearch(''); searchField.current?.focus();
        }}>Clear</button>}
        <label><span className="creator-account-sr-only">Search lineups</span><input ref={searchField} type="search" value={searchInput} maxLength={60} placeholder="Search lineups" onChange={event => { setSearchInput(event.target.value); setSearchError(false); if (!event.target.value.trim()) submitSearch(''); }}/></label>
        <button type="submit" aria-label="Search"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg></button>
      </form>
      {searchError && <p role="alert">Use a title search without asterisks or control characters.</p>}
      {checking ? <p role="status">Loading creations…</p> : error === 'sign-in' ? <p role="alert">Sign in to view your creations. <a href="/account">Sign in</a></p>
        : error === 'account-changed' ? <p role="alert">Your account changed. <a href="/account/creations">Reload your creations</a>.</p>
        : error === 'unavailable' ? <p role="alert">Your creations are temporarily unavailable. Try again later.</p>
        : tab==='drafts'&&cloudDraftsEnabled?<>
          {draftUnavailable&&<p role="alert">Account drafts are temporarily unavailable. Saved lineups are still available.</p>}
          {importError&&<p role="alert">Your local draft could not be imported. Close other editing tabs, then retry, or choose the browser copy you want to import. <a href="/create">Resume or retry import</a>.</p>}
          {visibleRecoveries.length>0&&<><h2>Unsynced changes on this browser</h2>
            <p className="creator-account-library-note">These edits are not confirmed on your account yet. Resume to recover or save a copy.</p>
            <ol className="creator-account-creation-list">{visibleRecoveries.map(item=><li key={item.editorId} className="creator-account-creation">
              <strong>{item.title}</strong><p>{item.selected} of {item.slots} players selected</p>
              <a className="creator-account-primary" href={'/create?draft='+encodeURIComponent(item.id)+'&recovery='+encodeURIComponent(item.editorId)}>Recover changes</a>
            </li>)}</ol></>}
          {visibleGuestCopies.length>0&&<><h2>Guest drafts on this browser</h2>
            <p className="creator-account-library-note">These drafts are not linked to an account. Choose a draft to save it to your signed-in account.</p>
            <ol className="creator-account-creation-list">{visibleGuestCopies.map(item=><li key={item.id} className="creator-account-creation"><strong>{item.title}</strong>
              <a className="creator-account-primary" href={'/create?guestDraft='+encodeURIComponent(item.id)}>Import guest draft</a></li>)}</ol></>}
          <p className="creator-account-library-note">Drafts are private and saved to your account.</p>
          {visibleAccountDrafts.length?<ol className="creator-account-creation-list">{visibleAccountDrafts.map(item=><li key={item.id} className="creator-account-creation">
            <div className="creator-account-creation-heading"><strong>{item.title}</strong><time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleDateString()}</time><small className="creator-account-creation-visibility">Draft</small></div>
            <p className="creator-account-library-note">{item.selected} of {item.slots} players selected</p>
            <div className="creator-account-creation-actions">
              <a className="creator-account-primary" href={'/create?draft='+encodeURIComponent(item.id)}>Resume draft</a>
              <button className="creator-account-secondary" type="button" disabled={discardBusy} onClick={()=>{setDiscardConfirm(item.id);setDiscardError(false);}}>Discard draft</button>
            </div>
            {discardConfirm===item.id&&<div><p>Discard this draft? This does not delete any issued lineup or score.</p>
              <div className="creator-account-creation-actions">
                <button className="creator-account-secondary" disabled={discardBusy} type="button" onClick={()=>setDiscardConfirm(null)}>Cancel</button>
                <button className="creator-account-primary" disabled={discardBusy} type="button" onClick={()=>void discard(item)}>{discardBusy?'Discarding…':'Confirm discard'}</button>
              </div>
              {discardError&&<p role="alert">Could not confirm discard. Retry or reload to check the latest version.</p>}
            </div>}
          </li>)}</ol>:draftUnavailable?null:<p>{search?'No matching drafts.':'No saved drafts yet.'}</p>}
        </>: tab === 'drafts' ? <>
          <p className="creator-account-library-note">Your current draft is saved in this browser tab.</p>
          {visibleDraft ? <ol className="creator-account-creation-list"><li className="creator-account-creation">
            <div className="creator-account-creation-heading"><strong>{visibleDraft.title}</strong><small className="creator-account-creation-visibility">Draft</small></div>
            <p className="creator-account-library-note">{visibleDraft.selected} of {visibleDraft.slots} players selected</p>
            <a className="creator-account-primary" href="/create">Resume draft</a>
          </li></ol> : <p>{search ? 'No matching drafts.' : 'No draft in this tab.'}</p>}
        </> : null}
        <div key={accountScope??'unverified'} hidden={checking||error!==null||tab!=='saved'} inert={checking||error!==null||tab!=='saved'}>
          <div className="ib-between"><h2>Your lineups</h2>{nextCursor||!creations||creations.length<2?<small>Newest first</small>:
            <select aria-label="Sort saved lineups" value={oldestFirst?'oldest':'newest'} onChange={e=>setOldestFirst(e.target.value==='oldest')}>
              <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
            </select>}</div>
          {creations?.length === 0 && <p>{search ? 'No matching lineups.' : 'No saved lineups yet.'}</p>}
          {creations && creations.length > 0 && <>
            {reportsEnabled&&<div className="ib-line ib-head"><span>Lineup</span><span>Plays</span><span>Avg pts</span></div>}
            <ol className={reportsEnabled?'ib-list':'creator-account-creation-list'}>
            {(oldestFirst&&!nextCursor?[...creations].reverse():creations).map(creation => <CreationRow accountScope={reportsEnabled?accountScope:null} key={creation.puzzleId} creation={creation} copyStatus={copyStatus}
              attributionEnabled={attributionEnabled} onCopy={id => { void copyFriendLink(id); }} />)}
          </ol>
          <p className="creator-account-library-note">Anyone with a friend link can play.</p></>}
          {nextCursor && <p><button className="creator-account-secondary" type="button" disabled={loadingMore} onClick={() => { void loadOlder(); }}>
            {loadingMore ? 'Loading older lineups…' : 'Show older lineups'}
          </button></p>}
          {olderError && <p role="alert">Older lineups are temporarily unavailable. Try again.</p>}
        </div>
    </div>
  </main>;
}
