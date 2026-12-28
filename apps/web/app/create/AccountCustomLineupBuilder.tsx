'use client';
import React,{useCallback,useEffect,useRef,useState,type JSX} from 'react';
import {CustomNineCreatorView,type CloudDraftBinding} from '../admin/custom-nine/CustomNineCreatorView';
import {parseCustomLineupDraft,withDraftVisibility,type CustomLineupDraft} from '../admin/custom-nine/customLineupDraftSession';
import {isAccountDraftId} from '../accountCustomDraft';
import {CommunityChoice,CommunityVisibility,useCommunityByline} from '../components/CommunityVisibility';
import {AccountDraftBrowserError,clearDraftRecovery,createAccountDraftSaveQueue,importGuestAccountDraft,loadDraftRecovery,newAccountDraftId,persistDraftRecovery,readBrowserAccountDraft,reconcileDraftRecovery,verifyDraftSession,writeBrowserAccountDraft,type DraftRecovery} from '../accountCustomDraftBrowser';

type Props={gameplayAvailable:boolean;variableStrikesAvailable:boolean;communityEnabled?:boolean};
type Loaded={kind:'guest';accountId:null}|{kind:'issued';accountId:string;puzzleId:string}|
  {kind:'account';accountId:string;id:string;editorId:string;recovery:DraftRecovery;conflict:boolean};
type State=Loaded|{kind:'blocked';message:string};
function initialBlank():CustomLineupDraft{return {title:'',slots:Array.from({length:9},()=>null),strikeLimit:3};}
function currentUrl():URL {
  return new URL((globalThis as unknown as {location:{href:string}}).location.href);
}
function draftUrl(id:string,editorId?:string){return '/create?draft='+encodeURIComponent(id)+(editorId?'&recovery='+encodeURIComponent(editorId):'');}
function setDraftUrl(id:string,editorId:string){
  const browser=globalThis as unknown as {location:{href:string};history:{state:unknown;replaceState(state:unknown,title:string,url:string):void}};
  try{if(currentUrl().searchParams.get('draft')!==id||currentUrl().searchParams.get('recovery')!==editorId)browser.history.replaceState(browser.history.state,'',draftUrl(id,editorId));}catch{/* The account save remains authoritative. */}
}
const draftsUrl = '/account/creations?tab=drafts';
function navigate(url:string){(globalThis as unknown as {location:{assign(url:string):void}}).location.assign(url);}
async function load(accountId:string|null,signal:AbortSignal):Promise<State>{
  const url=currentUrl(),id=url.searchParams.get('draft'),recoveryId=url.searchParams.get('recovery'),fresh=url.searchParams.get('new')==='1',guestId=url.searchParams.get('guestDraft');
  if(recoveryId!==null&&(!isAccountDraftId(recoveryId)||id===null))return {kind:'blocked',message:'This recovery link is invalid.'};
  if((id!==null&&!isAccountDraftId(id))||(id!==null&&fresh)||(guestId!==null&&(!isAccountDraftId(guestId)||id!==null||fresh)))return {kind:'blocked',message:'This draft link is invalid.'};
  if(accountId===null)return id!==null
    ? {kind:'blocked',message:'Sign in to resume this account draft.'} : {kind:'guest',accountId:null};
  if(id!==null){
    const stored=await readBrowserAccountDraft(accountId,id,signal);
    if(signal.aborted)throw new Error('Cancelled');
    const local=recoveryId?loadDraftRecovery(accountId,id,recoveryId):null;
    if(stored?.kind==='issued'&&!local)return {kind:'issued',accountId,puzzleId:stored.puzzleId};
    const recovered=reconcileDraftRecovery(stored,local);
    if(!recovered)return {kind:'blocked',message:'This draft is unavailable for your account.'};
    // Distinct editor journals prevent normal simultaneous tabs from clobbering
    // each other's unacknowledged edits. Transfer only after successful storage.
    let editorId=newAccountDraftId();
    if(local&&recoveryId){
      if(persistDraftRecovery(accountId,id,editorId,recovered.recovery)){
        const current=loadDraftRecovery(accountId,id,recoveryId);
        if(JSON.stringify(current)===JSON.stringify(local))clearDraftRecovery(accountId,id,recoveryId);
      }else editorId=recoveryId;
    }
    return {kind:'account',accountId,id,editorId,...recovered};
  }
  if(!fresh){
    const imported=await importGuestAccountDraft(accountId,signal,guestId??undefined);
    if(imported?.kind==='issued')return {kind:'issued',accountId,puzzleId:imported.puzzleId};
    if(imported?.kind==='saved'){
      return {kind:'account',accountId,id:imported.id,editorId:newAccountDraftId(),conflict:false,
        recovery:{revision:imported.revision,base:imported.payload,current:imported.payload,pending:null}};
    }
  }
  const blank=initialBlank();
  return {kind:'account',accountId,id:newAccountDraftId(),editorId:newAccountDraftId(),conflict:false,
    recovery:{revision:0,base:blank,current:blank,pending:null}};
}

function SyncedBuilder({state,visible,...props}:Props&{state:Extract<Loaded,{kind:'account'}>;visible:boolean}):JSX.Element{
  const {accountId,id,editorId}=state;
  const [localDurable,setLocalDurable]=useState(true);
  const [version,setVersion]=useState(0);
  const [editorInitial,setEditorInitial]=useState(state.recovery.current);
  const [editorGeneration,setEditorGeneration]=useState(0);
  const [refreshing,setRefreshing]=useState(false);
  const refreshGeneration=useRef(0);
  const wasHidden=useRef(false);
  const issuedLocally=useRef(false);
  const [leaving,setLeaving]=useState(false);
  const [conflict,setConflict]=useState(state.conflict);
  const [auto,setAuto]=useState(true);
  const [status,setStatus]=useState<'idle'|'saving'|'saved'|'unavailable'|'limit'|'changed'>('idle');
  const byline=useCommunityByline(accountId,props.communityEnabled===true);
  const [submitted,setSubmitted]=useState<boolean>();
  const [issued,setIssued]=useState<string|null>(null);
  const [copying,setCopying]=useState(false);
  const [copyError,setCopyError]=useState<'limit'|'unavailable'|null>(null);
  const copyAttempt=useRef<{id:string;editorId:string;payload:CustomLineupDraft}|null>(null);
  const intentionalNavigation=useRef(false);
  const [queue]=useState(()=>createAccountDraftSaveQueue(state.recovery,
    (revision,payload)=>writeBrowserAccountDraft(accountId,id,revision,payload),
    recovery=>{
      setLocalDurable(persistDraftRecovery(accountId,id,editorId,recovery));
      setVersion(n=>n+1);
    }));
  const changedAccount=status==='changed';
  const pauseAuto=changedAccount||status==='limit';
  const save=useCallback(async(whileHiding=false)=>{
    if(changedAccount||(!visible&&!whileHiding)||conflict||copyAttempt.current||issuedLocally.current)return false;
    setStatus('saving');
    try{
      const result=await queue.flush();
      if(result?.kind==='issued'){clearDraftRecovery(accountId,id,editorId);setIssued(result.puzzleId);return false;}
      setStatus(queue.snapshot().revision>0?'saved':'idle');
      return true;
    }catch(error){
      setAuto(false);
      if(error instanceof AccountDraftBrowserError){
        if(error.kind==='conflict'||error.kind==='not_found'){setConflict(true);return false;}
        if(error.kind==='account_changed'){setStatus('changed');return false;}
        if(error.kind==='limit'){setStatus('limit');return false;}
      }
      setStatus('unavailable');return false;
    }
  },[accountId,id,editorId,queue,visible,conflict,changedAccount]);
  useEffect(()=>{
    if(state.recovery.revision>0||queue.dirty())setDraftUrl(id,editorId);
    setLocalDurable(persistDraftRecovery(accountId,id,editorId,queue.snapshot()));
    const unload=(event:Event)=>{if(queue.dirty()&&!intentionalNavigation.current){event.preventDefault();(event as unknown as {returnValue:string}).returnValue='';}};
    window.addEventListener('beforeunload',unload);
    return()=>window.removeEventListener('beforeunload',unload);
  },[accountId,id,editorId,queue,state.recovery.revision]);
  useEffect(()=>{
    if(!visible||pauseAuto||!auto||conflict||status==='saving'||!queue.dirty())return;
    const timer=setTimeout(()=>{void save();},350);
    return()=>clearTimeout(timer);
  },[version,visible,pauseAuto,auto,conflict,status,queue,save]);
  // The latest confirmed clean revision is refreshed on return to the editor.
  // A dirty editor keeps its exact pending revision and CAS-protected changes.
  useEffect(()=>{
    if(!visible){wasHidden.current=true;setRefreshing(false);return;}
    if(!wasHidden.current||issuedLocally.current||queue.dirty()||conflict||queue.snapshot().revision===0)return;
    wasHidden.current=false;
    const controller=new AbortController(),generation=++refreshGeneration.current;
    setRefreshing(true);
    void (async()=>{
      try{
        const stored=await readBrowserAccountDraft(accountId,id,controller.signal);
        if(controller.signal.aborted||generation!==refreshGeneration.current||issuedLocally.current||queue.dirty())return;
        if(stored?.kind==='issued'){clearDraftRecovery(accountId,id,editorId);setIssued(stored.puzzleId);}
        else if(!stored)setConflict(true);
        else if(queue.adoptClean(stored)){
          setEditorInitial(stored.payload);setEditorGeneration(n=>n+1);setStatus('saved');
        }
      }catch(error){
        if(!controller.signal.aborted){
          if(error instanceof AccountDraftBrowserError&&error.kind==='account_changed')setStatus('changed');
          else setStatus('unavailable');
        }
      }finally{if(!controller.signal.aborted&&generation===refreshGeneration.current)setRefreshing(false);}
    })();
    return()=>controller.abort();
  },[visible,accountId,id,editorId,queue,conflict]);
  // Start the same bounded, idempotent save on hide instead of waiting for debounce.
  useEffect(()=>{
    function flushHidden(){if(visible&&queue.dirty()&&!conflict&&!pauseAuto&&!issuedLocally.current)void save(true);}
    function visibility(){if(document.visibilityState==='hidden')flushHidden();}
    function online(){if(visible&&!pauseAuto&&queue.dirty()&&!conflict){setAuto(true);void save();}}
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('pagehide',flushHidden);window.addEventListener('online',online);
    return()=>{document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',flushHidden);window.removeEventListener('online',online);};
  },[visible,queue,conflict,save,pauseAuto]);
  // Keep visibility in the same revision and recovery journal as every other edit.
  const publicListing=!queue.snapshot().current.unlisted;
  const updateDraft=useCallback((payload:CustomLineupDraft)=>{
    if(JSON.stringify(queue.snapshot().current)===JSON.stringify(payload))return;
    setDraftUrl(id,editorId);queue.update(payload);
    if(!conflict)setAuto(true);
  },[id,editorId,queue,conflict]);
  const onChange=useCallback((payload:CustomLineupDraft)=>{
    const parsed=parseCustomLineupDraft(payload);
    if(parsed)updateDraft(withDraftVisibility(parsed,!queue.snapshot().current.unlisted));
  },[queue,updateDraft]);
  function setPublicListing(value:boolean){
    updateDraft(withDraftVisibility(queue.snapshot().current,value));
  }
  async function prepareIssue(payload:CustomLineupDraft){
    onChange(payload);
    if(refreshing||!await save()||queue.snapshot().revision===0||queue.dirty())throw new Error('Draft not confirmed');
    return {accountId,draftId:id,draftRevision:queue.snapshot().revision};
  }
  async function copy(){
    if(copying||!visible||changedAccount)return;
    const attempt=copyAttempt.current??{id:newAccountDraftId(),editorId:newAccountDraftId(),payload:queue.snapshot().current};
    copyAttempt.current=attempt;
    // Persist the new stable identity before a request can be ambiguously committed.
    persistDraftRecovery(accountId,attempt.id,attempt.editorId,{revision:0,base:initialBlank(),current:attempt.payload,pending:{revision:0,payload:attempt.payload}});
    setCopying(true);setCopyError(null);
    try{
      const result=await writeBrowserAccountDraft(accountId,attempt.id,0,attempt.payload);
      if(result.kind!=='saved'||JSON.stringify(result.payload)!==JSON.stringify(attempt.payload))throw new Error('Copy unavailable');
      clearDraftRecovery(accountId,attempt.id,attempt.editorId);
      clearDraftRecovery(accountId,id,editorId);
      intentionalNavigation.current=true;navigate(draftUrl(attempt.id));
    }catch(error){
      if(error instanceof AccountDraftBrowserError && error.kind==='account_changed')setStatus('changed');
      else setCopyError(error instanceof AccountDraftBrowserError && error.kind==='limit' ? 'limit' : 'unavailable');
      setCopying(false);
    }
  }
  const afterIssue=(puzzleId:string)=>props.communityEnabled&&visible?<>{submitted!==undefined &&
    <p role="status">{submitted ? 'Published in Discover. Your friend link works too.'
      : 'Lineup saved. Check Community listing below to confirm or publish it.'}</p>}
    <CommunityVisibility key={puzzleId} puzzleId={puzzleId} onManage={()=>setSubmitted(undefined)}/></>:null;
  if(issued)return <main className="creator-account-page"><header className="creator-account-masthead"><h1>Lineup saved</h1></header>
    <div className="creator-account-content"><a className="creator-account-primary" href={'/custom/'+issued}>Open lineup</a>
      {afterIssue(issued)}<a href="/account/creations">My Creations</a></div></main>;
  function discardEdits(){
    if(!visible || !conflict || copying || copyAttempt.current) return;
    if(!window.confirm('Discard your unsaved edits and reload the account draft? This cannot be undone.')) return;
    clearDraftRecovery(accountId,id,editorId);
    intentionalNavigation.current=true;
    navigate(draftUrl(id));
  }
  const atLimit=conflict ? copyError==='limit' : status==='limit';
  const manageSeparately=changedAccount || conflict || atLimit || (status==='unavailable' && queue.dirty());
  const notice=<div className="custom-lineup-draft-status" role="status">
    {changedAccount?<p>Your account changed. Reload before editing or saving.</p>
      : conflict?<><p>A newer version of this draft exists. Your changes have not overwritten it.</p>
      <button type="button" onClick={()=>void copy()} disabled={copying}>{copyError?'Retry saving copy':'Save a copy'}</button>
      {!copyAttempt.current&&<button type="button" onClick={discardEdits}>Discard unsaved edits and reload</button>}
      {copyError==='unavailable'&&<p>Could not confirm the copy. Retry safely.</p>}</>
      : status==='limit'?<button type="button" onClick={()=>void save()}>Retry save</button>
      : status==='unavailable'?<><p>Could not confirm the save. Your changes are not yet synced.</p><button type="button" onClick={()=>{setAuto(true);void save();}}>Retry save</button></>
      : <p>{status==='saving'?'Saving draft…':queue.dirty()?'Unsaved changes':queue.snapshot().revision>0?'Draft saved to your account':'Drafts autosave to your account.'}</p>}
    {atLimit&&<p>Your account has reached the 100-draft limit. Keep this tab open. Finish or discard a saved draft in the other tab, then retry here.</p>}
    {manageSeparately ? <a className="builder-drafts" href={draftsUrl} target="_blank" rel="noopener noreferrer">
      Manage drafts in a new tab
    </a> : <a className="builder-drafts" href={draftsUrl} onClick={event=>{
      if(!queue.dirty())return;
      event.preventDefault();
      if(leaving)return;
      setLeaving(true);
      void save().then(saved=>{
        if(saved&&!queue.dirty()){intentionalNavigation.current=true;navigate(draftsUrl);}
      }).finally(()=>setLeaving(false));
    }}>{leaving?'Saving before leaving…':'Drafts'}</a>}
    {refreshing&&<p>Checking for newer draft edits…</p>}
    {queue.dirty()&&!localDurable&&<p role="alert">Browser recovery storage is unavailable. Keep this page open until the draft is saved to your account.</p>}
  </div>;
  const binding:CloudDraftBinding={
    ...(props.communityEnabled ? {sharing:{byline:publicListing ? byline : null,control:(disabled:boolean)=>
      <CommunityChoice byline={byline} publicListing={publicListing} setPublicListing={setPublicListing} disabled={disabled||!visible||conflict}/>}} : {}),
    initial:editorInitial,onChange,prepareIssue,onIssued:(_id,published)=>{setSubmitted(published);issuedLocally.current=true;clearDraftRecovery(accountId,id,editorId);},onStartAnother:()=>{intentionalNavigation.current=true;navigate('/create?new=1');},
    readOnly:refreshing||leaving||copying||copyAttempt.current!==null||status==='changed',notice,afterIssue};
  return <CustomNineCreatorView key={editorGeneration} mode="v2" audience="public" gameplayAvailable={props.gameplayAvailable}
    variableStrikesAvailable={props.variableStrikesAvailable} cloudDraft={binding}/>;
}

export default function AccountCustomLineupBuilder(props:Props):JSX.Element{
  const [state,setState]=useState<State|null>(null);
  const loaded=useRef<Loaded|null>(null);
  const [checking,setChecking]=useState(true);
  const [unavailable,setUnavailable]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active:AbortController|null=null;
    let blocked=false;
    function hide(){active?.abort();setChecking(true);}
    function refresh(){
      if(blocked||document.visibilityState==='hidden')return;
      hide();setUnavailable(false);
      const c=new AbortController();active=c;
      void (async()=>{
        try{
          const accountId=await verifyDraftSession(c.signal);
          if(c.signal.aborted)return;
          if(loaded.current){
            if(loaded.current.accountId!==accountId){
              blocked=true;setState({kind:'blocked',message:'Your account changed. Reload to continue.'});
            }
          }else{
            const next=await load(accountId,c.signal);
            if(c.signal.aborted)return;
            if(next.kind==='blocked')blocked=true;else loaded.current=next;
            setState(next);
          }
          setChecking(false);
        }catch{
          if(!c.signal.aborted){setUnavailable(true);setChecking(true);}
        }
      })();
    }
    function visible(){if(document.visibilityState==='visible')refresh();else hide();}
    function restored(event:PageTransitionEvent){if(event.persisted)refresh();}
    refresh();
    document.addEventListener('visibilitychange',visible);window.addEventListener('focus',refresh);
    window.addEventListener('pagehide',hide);window.addEventListener('pageshow',restored);
    return()=>{active?.abort();document.removeEventListener('visibilitychange',visible);window.removeEventListener('focus',refresh);
      window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',restored);};
  },[retry]);
  return <>
    {checking&&<main className="creator-account-page"><header className="creator-account-masthead"><h1>Create a Lineup</h1></header>
      <div className="creator-account-content">{unavailable?<><p role="alert">Could not verify your draft. Retry before continuing.</p><button className="creator-account-secondary" type="button" onClick={()=>setRetry(n=>n+1)}>Try again</button> <a href={draftsUrl}>Drafts and recovery</a> <a href="/create?new=1">Start another draft</a></>:<p role="status">Checking draft…</p>}</div></main>}
    {state&&<div hidden={checking} inert={checking}>
      {state.kind==='guest'?<CustomNineCreatorView mode="v2" audience="public" durableGuestDraft gameplayAvailable={props.gameplayAvailable} variableStrikesAvailable={props.variableStrikesAvailable}/>
        :state.kind==='account'?<SyncedBuilder key={state.accountId+':'+state.id+':'+state.editorId} state={state} visible={!checking} {...props}/>
        :<main className="creator-account-page"><header className="creator-account-masthead"><h1>Create a Lineup</h1></header><div className="creator-account-content">
          {state.kind==='issued'?<><p>This draft has already been issued.</p><a className="creator-account-primary" href={'/custom/'+state.puzzleId}>Open lineup</a>
            {props.communityEnabled&&!checking&&<CommunityVisibility key={state.puzzleId} puzzleId={state.puzzleId}/>}</>:<p role="alert">{state.message}</p>}
          <a href="/account">My Account</a><a href="/account/creations">My Creations</a>
        </div></main>}
    </div>}
  </>;
}
