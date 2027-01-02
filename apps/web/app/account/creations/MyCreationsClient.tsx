'use client';
import { CreatorAttributionEditor } from './CreatorAttributionEditor';
import React, { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { parseCustomLineupTitle } from '@initial-baseball/shared';
import { parseAccountDraftSummaries, type AccountDraftSummary } from '../../accountCustomDraft';
import { importGuestAccountDraft, verifyDraftSession, listDraftRecoveries, listDurableGuestDrafts, withAccountDraftDeadline, type DraftRecoverySummary } from '../../accountCustomDraftBrowser';
import { CUSTOM_LINEUP_DRAFT_KEY, readCustomLineupDraftSummary } from '../../admin/custom-nine/customLineupDraftSession';
import { creationShareUrl } from '../../customLineupShareUrl';
export { creationShareUrl } from '../../customLineupShareUrl';

type Creation = Readonly<{ puzzleId: string; title: string; issuedAt: string; listed?:boolean; plays?:number; average?:number|null }>;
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

const emptySearch = { input: '', query: '', invalid: false };
const emptyFilters = { saved: emptySearch, drafts: emptySearch };
type Owner = { id: string|null; scope: string; query: string };

async function savedPage(signal: AbortSignal, accountId: string|null, owner: Owner|null, cursor?:string) {
  function read(query:string, after?:string) {
    const params = new URLSearchParams();
    if (after) params.set('cursor',after);
    if (query) params.set('q',query);
    return withAccountDraftDeadline(async deadline=>{
      const response = await fetch('/api/account/creations'+(params.size?'?'+params:''),{
        credentials:'same-origin',cache:'no-store',signal:deadline,
        ...(accountId?{headers:{'x-expected-account-id':accountId}}:{}),
      });
      if(response.status===401)return 'sign-in' as const;
      if(response.status===409)return 'account-changed' as const;
      const page=response.ok && parseCreationsPage(await response.json());
      if(!page)throw new Error('Unavailable');
      return page;
    },signal);
  }
  // Legacy mode has no verified account ID. Check the unfiltered scope before
  // sending a private title, including on focus, retry and cached page return.
  if(!accountId && owner?.query){
    const first=await read('');
    if(typeof first==='string'||first.accountScope!==owner.scope)return first;
  }
  const page=await read(owner?.query??'',cursor);
  if(typeof page!=='string' && owner?.query && page.accountScope!==owner.scope)return 'account-changed' as const;
  return page;
}

function draftPage(accountId:string,signal:AbortSignal){
  return withAccountDraftDeadline(async deadline=>{
    const response=await fetch('/api/account/drafts',{credentials:'same-origin',cache:'no-store',signal:deadline,
      headers:{'x-expected-account-id':accountId}});
    if(response.status===401)return 'sign-in' as const;
    if(response.status===409)return 'account-changed' as const;
    return response.ok?parseAccountDraftSummaries(await response.json()):null;
  },signal);
}

function date(value:string){
  const when=new Date(value);
  return <time dateTime={value}>{when.toLocaleDateString('en-US',{month:'short',day:'numeric',
    ...(when.getFullYear()===new Date().getFullYear()?{}:{year:'numeric'})})}</time>;
}

function Resume({item}:{item:{title:string;selected:number;slots:number;id?:string;updatedAt?:string}}) {
  const description='draft-details-'+(item.id??'local');
  return <a className="ib-line" aria-label={'Resume draft '+item.title} aria-describedby={description} href={item.id?'/create?draft='+encodeURIComponent(item.id):'/create'}>
    <span><strong>{item.title}</strong><small id={description}>{item.selected} of {item.slots} players{item.updatedAt&&<> · Edited {date(item.updatedAt)}</>}</small></span>
    <span className="ib-row-action">Resume <span aria-hidden="true">›</span></span>
  </a>;
}

/** Safe, metadata-only row, also independently rendered in privacy regression tests. */
export function CreationRow({ accountScope, creation, copyStatus, onCopy, attributionEnabled, onOwnerLost }: {
  onOwnerLost?: () => void;
  accountScope?: string | null; creation: Creation; copyStatus: CopyStatus; onCopy: (id: string) => void; attributionEnabled?: boolean;
}): JSX.Element {
  const [sharing,setSharing]=useState(false);
  const metadata=<small>{typeof creation.listed==='boolean'&&(creation.listed?'Public · ':'Link only · ')}
    {typeof creation.plays==='number'&&<>{creation.plays} {creation.plays===1?'play':'plays'} · </>}{date(creation.issuedAt)}
    {typeof creation.average==='number'&&<> · {creation.average.toFixed(1)} avg pts</>}</small>;
  if(accountScope)return <li>
    <a className="ib-line" href={'/account/creations/'+creation.puzzleId}>
      <span><strong>{creation.title}</strong>{metadata}</span>
      <span className="ib-row-action">Report <span aria-hidden="true">›</span></span>
    </a>
  </li>;
  return <li className="creator-account-creation">
    <div className="creator-account-creation-heading">
      <strong>{creation.title}</strong>
      {metadata}
    </div>
    <div className="creator-account-creation-actions">
      <a className="creator-account-secondary" href={'/custom/' + encodeURIComponent(creation.puzzleId)}>Open friend link</a>
      <button className="creator-account-primary" type="button" onClick={() => onCopy(creation.puzzleId)}>
        Copy friend link
      </button>
    </div>
    {attributionEnabled&&<>
      <button className="creator-account-secondary" type="button" aria-expanded={sharing} onClick={()=>setSharing(!sharing)}>Sharing settings</button>
      {sharing&&<CreatorAttributionEditor puzzleId={creation.puzzleId} onOwnerLost={onOwnerLost}/>}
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
  // The HTML arrives before onClick. Enable both tabs at hydration, independently of account latency.
  const [interactive,setInteractive]=useState(false);
  const [tab, setTab] = useState<'saved' | 'drafts'>(initialTab);
  function selectTab(next: 'saved' | 'drafts') {
    const url = new URL(window.location.href);
    if (next === 'drafts') url.searchParams.set('tab', next);
    else url.searchParams.delete('tab');
    window.history.replaceState(null, '', url);
    setTab(next);
  }
  const searchField = useRef<HTMLInputElement>(null);
  const [filters,setFilters] = useState(emptyFilters);
  const owner = useRef<Owner|null>(null);
  const refreshList = useRef<()=>void>(()=>{});
  const [draft, setDraft] = useState<ReturnType<typeof readCustomLineupDraftSummary>>(null);
  const [accountDrafts,setAccountDrafts]=useState<AccountDraftSummary[]>([]);
  const [localRecoveries,setLocalRecoveries]=useState<DraftRecoverySummary[]>([]);
  const [guestCopies,setGuestCopies]=useState<ReturnType<typeof listDurableGuestDrafts>>([]);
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
  const active = useRef<AbortController | null>(null);
  const olderController = useRef<AbortController | null>(null);

  const forgetOwner=useCallback(()=>{
    owner.current=null;
    setFilters(emptyFilters);setOldestFirst(false);setCreations(null);setAccountScope(null);setCopyStatus(null);
  },[]);
  const endSession=useCallback((reason:'sign-in'|'account-changed')=>{
    active.current?.abort();olderController.current?.abort();discardController.current?.abort();
    forgetOwner();setNextCursor(null);setAccountDrafts([]);setLocalRecoveries([]);setGuestCopies([]);setDraft(null);
    setChecking(false);setError(reason);
  },[forgetOwner]);
  // The editor stays mounted while hidden. Only its own verified scope can be
  // invalidated, including while an older focus refresh is still in flight.
  const onOwnerLost=useCallback(()=>{
    if(accountScope&&owner.current?.scope===accountScope)endSession('account-changed');
  },[accountScope,endSession]);
  async function copyFriendLink(puzzleId: string): Promise<void> {
    const session=owner.current;
    const browser = globalThis as typeof globalThis & {
      location?: { origin: string };
      navigator?: { clipboard?: { writeText(value: string): Promise<void> } };
    };
    const url = creationShareUrl(puzzleId, browser.location?.origin ?? '');
    if (!url || !browser.navigator?.clipboard?.writeText) {
      if(owner.current===session)setCopyStatus({ id: puzzleId, ok: false });
      return;
    }
    try {
      await browser.navigator.clipboard.writeText(url);
      if(owner.current===session)setCopyStatus({ id: puzzleId, ok: true });
    } catch {
      if(owner.current===session)setCopyStatus({ id: puzzleId, ok: false });
    }
  }

  useEffect(() => {
    setInteractive(true);
    function hide() {
      active.current?.abort(); olderController.current?.abort(); discardController.current?.abort();
      setChecking(true); setLoadingMore(false); setOlderError(false); setCopyStatus(null);
      setNextCursor(null); setError(null); setDraft(null);setDraftUnavailable(false);setAccountDrafts([]);setLocalRecoveries([]);setGuestCopies([]);setImportError(false);setDiscardConfirm(null);setDiscardBusy(false);setDiscardError(false);
    }
    function refresh() {
      hide();
      if (document.visibilityState === 'hidden') return;
      const controller = new AbortController();
      active.current = controller;
      void (async()=>{
        try{
          const expectedAccount=cloudDraftsEnabled?await verifyDraftSession(controller.signal):null;
          if(controller.signal.aborted)return;
          if(cloudDraftsEnabled&&!expectedAccount)return endSession('sign-in');
          if(owner.current&&owner.current.id!==expectedAccount)forgetOwner();
          if(expectedAccount){
            try{await importGuestAccountDraft(expectedAccount,controller.signal);}
            catch{if(!controller.signal.aborted)setImportError(true);}
            if(controller.signal.aborted)return;
          }
          // Either verified collection can survive an outage of the other. A
          // denial cancels both reads immediately, before any rows are shown.
          async function checked<T extends {accountScope:string}>(request:Promise<T|'sign-in'|'account-changed'|null>){
            const result=await request.catch(()=>null);
            if(controller.signal.aborted||!result)return null;
            if(typeof result==='string'){endSession(result);return null;}
            if(expectedAccount&&owner.current&&owner.current.scope!==result.accountScope){
              endSession('account-changed');return null;
            }
            return result;
          }
          const [page,drafts]=await Promise.all([
            checked(savedPage(controller.signal,expectedAccount,owner.current)),
            expectedAccount?checked(draftPage(expectedAccount,controller.signal)):null,
          ]);
          if(controller.signal.aborted)return;
          const scope=page?.accountScope??drafts?.accountScope;
          if(!scope)throw new Error('Creations unavailable');
          if(drafts&&drafts.accountScope!==scope)return endSession('account-changed');
          if(owner.current&&owner.current.scope!==scope)forgetOwner();
          if(expectedAccount){
            if(drafts)setAccountDrafts(drafts.drafts);
            else setDraftUnavailable(true);
            setLocalRecoveries(listDraftRecoveries(expectedAccount));
            setGuestCopies(listDurableGuestDrafts());
          }else try{
            const storage=(globalThis as unknown as {sessionStorage?:{getItem(key:string):string|null}}).sessionStorage;
            setDraft(readCustomLineupDraftSummary(storage?.getItem(CUSTOM_LINEUP_DRAFT_KEY)??null));
          }catch{/* Browser storage is optional. */}
          owner.current={id:expectedAccount,scope,query:owner.current?.query??''};
          setCreations(page?.creations??null);setAccountScope(scope);
          setNextCursor(page?.nextCursor??null);setChecking(false);
        }catch{if(!controller.signal.aborted){setCreations(null);setAccountScope(null);setError('unavailable');setChecking(false);}}
      })();
    }
    function visible() { if (document.visibilityState === 'visible') refresh(); else hide(); }
    function restored(event: PageTransitionEvent) { if (event.persisted) refresh(); }
    function focus() { if (document.visibilityState === 'visible') refresh(); }
    refreshList.current=refresh;
    refresh();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', focus);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restored);
    return () => {
      active.current?.abort(); olderController.current?.abort(); discardController.current?.abort();
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', focus);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restored);
    };
  }, [cloudDraftsEnabled,endSession,forgetOwner]);

  async function loadOlder(): Promise<void> {
    const session=owner.current;
    if (!session || checking || !nextCursor || !creations || loadingMore) return;
    const controller = new AbortController();
    olderController.current?.abort();
    olderController.current = controller;
    setLoadingMore(true);
    setOlderError(false);
    try {
      if(session.id&&session.query){
        const id=await verifyDraftSession(controller.signal);
        if(controller.signal.aborted)return;
        if(id!==session.id)return endSession(id?'account-changed':'sign-in');
      }
      const page=await savedPage(controller.signal,session.id,session,nextCursor);
      if(controller.signal.aborted)return;
      if(typeof page==='string')return endSession(page);
      const appended=appendCreationsPage(creations,accountScope,page);
      if(!appended)return endSession('account-changed');
      setCreations(appended);
      setNextCursor(page.nextCursor);
    } catch {
      if (!controller.signal.aborted) setOlderError(true);
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }

  async function discard(item:AccountDraftSummary){
    const draftOwner=owner.current?.id;
    if(!draftOwner||checking||discardBusy||discardConfirm!==item.id)return;
    const c=new AbortController();discardController.current?.abort();discardController.current=c;
    setDiscardBusy(true);setDiscardError(false);
    try{
      const result=await withAccountDraftDeadline(async signal=>{
        const response=await fetch('/api/account/drafts',{method:'POST',credentials:'same-origin',cache:'no-store',signal,
          headers:{'content-type':'application/json','x-expected-account-id':draftOwner},
          body:JSON.stringify({action:'discard',id:item.id,revision:item.revision})});
        if(response.status===401)return null;
        if(!response.ok){const failure=await response.json() as {error?:unknown};
          if(failure.error==='account_changed')return null;
          throw new Error('Discard unavailable');}
        return await response.json() as {kind?:unknown};
      },c.signal);
      if(c.signal.aborted)return;
      if(!result)return endSession('account-changed');
      if(result.kind!=='discarded')throw new Error('Discard unavailable');
      if(!c.signal.aborted){setAccountDrafts(items=>items.filter(d=>d.id!==item.id));setDiscardConfirm(null);}
    }catch{if(!c.signal.aborted)setDiscardError(true);}
    finally{if(!c.signal.aborted)setDiscardBusy(false);}
  }
  const matches=({title}:{title:string})=>title.toLowerCase().includes(filters.drafts.query.toLowerCase());
  const visibleDraft=draft&&matches(draft)?draft:null;
  const visibleAccountDrafts=accountDrafts.filter(matches);
  const visibleRecoveries=localRecoveries.filter(matches);
  const visibleGuestCopies=guestCopies.filter(matches);
  const filter=filters[tab];
  const savedUnavailable=tab==='saved'&&!checking&&!error&&creations===null;
  const locked=checking||error!==null||savedUnavailable;
  function retryUnfiltered(){
    if(!owner.current)return;
    owner.current={...owner.current,query:''};
    setFilters(current=>({...current,saved:emptySearch}));
    refreshList.current();
  }
  function updateSearch(input:string,submit:boolean){
    if(locked||!owner.current)return;
    const next=input.trim();
    const invalid=submit&&(next.length>120||Array.from(next).length>60||/[\u0000-\u001f\u007f*]/u.test(next));
    const query=invalid||(!submit&&next.length>0)?filter.query:next;
    setFilters({...filters,[tab]:{input,query,invalid}});
    if(query===filter.query)return;
    if(tab==='drafts'){setDiscardConfirm(null);return;}
    owner.current={...owner.current,query};
    refreshList.current();
  }
  return <main className="creator-account-page creator-account-creations-page">
    <header className="creator-account-masthead"><h1>My Creations</h1></header>
    <div className="creator-account-content creator-account-library ib-book ib-creations">
      <div className="creator-account-tabs" role="group" aria-label="Lineup status">
        <button type="button" disabled={!interactive} aria-pressed={tab === 'saved'} onClick={() => selectTab('saved')}>Saved lineups</button>
        <button type="button" disabled={!interactive} aria-pressed={tab === 'drafts'} onClick={() => selectTab('drafts')}>Drafts</button>
      </div>
      <form className="creator-account-search" role="search" onSubmit={event => { event.preventDefault(); updateSearch(filter.input,true); }}>
        {!locked&&filter.input&&<button type="button" aria-label="Clear search" onClick={() => {
          updateSearch('',true);searchField.current?.focus();
        }}>Clear</button>}
        <label><span className="creator-account-sr-only">{tab==='saved'?'Search lineups':'Search drafts'}</span>
          <input ref={searchField} type="search" autoComplete="off" readOnly={locked} value={locked?'':filter.input}
            maxLength={60} placeholder={tab==='saved'?'Search your lineups':'Search your drafts'}
            onChange={event=>updateSearch(event.target.value,false)}/></label>
        <button type="submit" disabled={locked} aria-label="Search"><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg></button>
      </form>
      {!locked&&filter.invalid && <p role="alert">Use a title search without asterisks or control characters.</p>}
      {checking ? <p role="status">Loading creations…</p> : error === 'sign-in' ? <p role="alert">Sign in to view your creations. <a href="/account">Sign in</a></p>
        : error === 'account-changed' ? <p role="alert">Your account changed. <a href="/account/creations">Reload your creations</a>.</p>
        : error === 'unavailable'||savedUnavailable ? <p role="alert">
          {savedUnavailable?'Saved lineups are temporarily unavailable. You can still use Drafts.':'Your creations are temporarily unavailable.'}{' '}
          <button type="button" className="creator-account-secondary" onClick={()=>refreshList.current()}>Retry</button>{' '}
          {filters.saved.query&&<button type="button" className="creator-account-secondary" onClick={retryUnfiltered}>Retry without saved search</button>}
        </p>
        : tab==='drafts'&&cloudDraftsEnabled?<>
          {draftUnavailable&&<p role="alert">Account drafts are temporarily unavailable. Saved lineups are still available. <button type="button" className="creator-account-secondary" onClick={()=>refreshList.current()}>Retry</button></p>}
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
          {visibleAccountDrafts.length?<ol className="ib-list">{visibleAccountDrafts.map(item=><li key={item.id} className="ib-draft">
            <Resume item={item}/>
            <button className="ib-discard" type="button" title="Discard draft" aria-label="Discard draft" aria-expanded={discardConfirm===item.id}
              disabled={discardBusy} onClick={()=>{setDiscardConfirm(item.id);setDiscardError(false);}}>…</button>
            {discardConfirm===item.id&&<div className="ib-discard-confirm"><p>Discard this draft? This does not delete any issued lineup or score.</p>
              <div className="creator-account-creation-actions">
                <button className="creator-account-secondary" disabled={discardBusy} type="button" onClick={()=>setDiscardConfirm(null)}>Cancel</button>
                <button className="creator-account-primary" disabled={discardBusy} type="button" onClick={()=>void discard(item)}>{discardBusy?'Discarding…':'Confirm discard'}</button>
              </div>
              {discardError&&<p role="alert">Could not confirm discard. Retry or reload to check the latest version.</p>}
            </div>}
          </li>)}</ol>:draftUnavailable||visibleGuestCopies.length||visibleRecoveries.length?null:
            <p>{filters.drafts.query?'No matching drafts.':'No saved drafts yet.'}</p>}
        </>: tab === 'drafts' ? <>
          {visibleDraft ? <ol className="ib-list"><li><Resume item={visibleDraft}/></li></ol> :
            <p>{filters.drafts.query ? 'No matching drafts.' : 'No draft in this tab.'}</p>}
          <p className="creator-account-library-note">Your current draft is saved in this browser tab.</p>
        </> : null}
        <div key={accountScope??'unverified'} hidden={locked||tab!=='saved'} inert={locked||tab!=='saved'}>
          {creations?.length === 0 && <p>{filters.saved.query ? 'No matching lineups.' : 'No saved lineups yet.'}</p>}
          {creations && creations.length > 0 && <>
            <ol className={reportsEnabled?'ib-list':'creator-account-creation-list'}>
            {(oldestFirst&&!nextCursor?[...creations].reverse():creations).map(creation => <CreationRow accountScope={reportsEnabled?accountScope:null} key={creation.puzzleId} creation={creation} copyStatus={copyStatus}
              attributionEnabled={attributionEnabled} onOwnerLost={onOwnerLost} onCopy={id => { void copyFriendLink(id); }} />)}
          </ol>
          {!nextCursor&&creations.length>1&&<div className="ib-between">
            <select aria-label="Sort saved lineups" value={oldestFirst?'oldest':'newest'} onChange={e=>setOldestFirst(e.target.value==='oldest')}>
              <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
            </select></div>}
          {!reportsEnabled&&<p className="creator-account-library-note">Anyone with a friend link can play.</p>}</>}
          {nextCursor && <p><button className="creator-account-secondary" type="button" disabled={loadingMore} onClick={() => { void loadOlder(); }}>
            {loadingMore ? 'Loading older lineups…' : 'Show older lineups'}
          </button></p>}
          {olderError && <p role="alert">Older lineups are temporarily unavailable. Try again.</p>}
        </div>
      <footer className="ib-shortcuts">
        {publicBrowse&&tab==='saved'&&<a className="discover-reset" href="/archive?tab=mine">View my public lineups →</a>}
        <div className="ib-between"><a href="/account">‹ My Account</a>
          <a className="ib-action" href={cloudDraftsEnabled?"/create?new=1":"/create"}>{cloudDraftsEnabled?"+ New lineup":"Open builder"}</a>
        </div>
      </footer>
    </div>
  </main>;
}
