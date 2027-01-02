// @vitest-environment jsdom
import React,{act} from 'react';
import { renderToString } from 'react-dom/server';
import { createRoot,hydrateRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { ACCOUNT_DRAFT_REQUEST_TIMEOUT_MS, persistDraftRecovery } from '../../accountCustomDraftBrowser';
import MyCreationsClient from './MyCreationsClient';
import { CUSTOM_LINEUP_DRAFT_KEY } from '../../admin/custom-nine/customLineupDraftSession';
const mockFetch=vi.fn<typeof fetch>();
const saved={puzzleId:'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000',title:'Mets Legends',issuedAt:'2026-12-23T12:00:00Z'};
const response=(creations:unknown[],accountScope='a'.repeat(64))=>Response.json({creations,nextCursor:null,accountScope});
let host:HTMLDivElement,root:Root;
beforeEach(()=>{
  Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
  vi.stubGlobal('fetch',mockFetch);mockFetch.mockReset();
  vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(()=>{window.history.replaceState(null,'','/');act(()=>root.unmount());host.remove();window.sessionStorage.clear();window.localStorage.clear();vi.restoreAllMocks();vi.unstubAllGlobals();});
async function render(props:React.ComponentProps<typeof MyCreationsClient>={}){await act(async()=>{root.render(<MyCreationsClient {...props}/>);});}
const input=()=>host.querySelector<HTMLInputElement>('input[type="search"]')!;
async function search(value:string,submit=true){
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input(),value);input().dispatchEvent(new Event('input',{bubbles:true}));});
  if(submit)await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Search"]')!.click());
}
function button(name:string){return [...host.querySelectorAll('button')].find(b=>b.textContent===name)!;}
it.each(['saved','drafts'] as const)('accepts the first enabled tab click before account reads finish from %s',async initialTab=>{
  const switchToDrafts=initialTab==='saved';
  const locationBefore='/account/creations'+(switchToDrafts?'':'?tab=drafts');
  window.history.replaceState(null,'',locationBefore);
  const view=<MyCreationsClient initialTab={initialTab}/>;
  act(()=>root.unmount());
  host.innerHTML=renderToString(view);
  const target=button(switchToDrafts?'Drafts':'Saved lineups');
  const before=[button('Saved lineups').disabled,button('Drafts').disabled];
  target.click();
  expect(window.location.pathname+window.location.search).toBe(locationBefore);
  const errors=vi.fn();
  let finish!:(value:Response)=>void;
  mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  await act(async()=>{root=hydrateRoot(host,view,{onRecoverableError:errors});});
  expect(before).toEqual([true,true]);
  expect(errors).not.toHaveBeenCalled();
  expect(target.isConnected).toBe(true);
  expect(target.disabled).toBe(false);
  expect(host.textContent).toContain('Loading creations');
  await act(async()=>{target.focus();target.click();});
  expect(target.getAttribute('aria-pressed')).toBe('true');
  expect(document.activeElement).toBe(target);
  expect(window.location.search).toBe(switchToDrafts?'?tab=drafts':'');
  await act(async()=>finish(response([saved])));
  expect(target.getAttribute('aria-pressed')).toBe('true');
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(host.textContent).not.toContain('Loading creations');
});
it('opens Drafts directly from Create and keeps the selected tab on reload',async()=>{
  window.history.replaceState(null,'','/account/creations?tab=drafts');
  mockFetch.mockResolvedValueOnce(response([saved]));
  await act(async()=>root.render(<MyCreationsClient initialTab="drafts"/>));
  expect(button('Drafts').getAttribute('aria-pressed')).toBe('true');
  expect(host.textContent).toContain('No draft in this tab.');
  await act(async()=>button('Saved lineups').click());
  expect(window.location.search).toBe('');
  await act(async()=>button('Drafts').click());
  expect(window.location.search).toBe('?tab=drafts');
  expect(mockFetch).toHaveBeenCalledTimes(1);
});
it('uses the existing current-tab draft and keeps saved lineup rows image-free',async()=>{
  window.sessionStorage.setItem(CUSTOM_LINEUP_DRAFT_KEY,JSON.stringify({title:'Draft Mets',slots:[null,null,null]}));
  mockFetch.mockResolvedValueOnce(response([saved]));await render();
  expect(host.textContent).toContain('Mets Legends');expect(host.querySelector('img')).toBeNull();
  expect(host.querySelector('input[type="search"]')).not.toBeNull();
  await act(async()=>button('Drafts').click());
  expect(host.textContent).toContain('Draft Mets');expect(host.textContent).toContain('this browser tab');
  expect(host.querySelector('[hidden][inert]')?.textContent).toContain('Mets Legends');
  expect([...host.querySelectorAll('strong')].filter(e=>!e.closest('[hidden]')).map(e=>e.textContent)).toEqual(['Draft Mets']);
  expect(host.querySelector('a[href="/create"][aria-label^="Resume draft"]')).not.toBeNull();
  expect([...host.querySelectorAll('a[href="/create"]')].some(a=>a.textContent==='Open builder')).toBe(true);
  await search('Unmatched');
  expect(host.textContent).toContain('No matching drafts.');
  await search('*');
  await act(async()=>button('Saved lineups').click());
  expect(input().value).toBe('');expect(host.querySelector('[role="alert"]')).toBeNull();
  await search('Raw input',false);
  await act(async()=>button('Drafts').click());
  expect(input().value).toBe('*');expect(host.textContent).toContain('without asterisks');
  expect(host.textContent).toContain('No matching drafts.');
  await act(async()=>button('Clear').click());
  expect(document.activeElement).toBe(input());expect(host.textContent).toContain('Draft Mets');
  await act(async()=>button('Saved lineups').click());
  expect(input().value).toBe('Raw input');expect(mockFetch).toHaveBeenCalledTimes(1);
});
it('submits title search to the server and removes stale results while checking a switched account',async()=>{
  mockFetch.mockResolvedValueOnce(response([saved]));await render();
  mockFetch.mockResolvedValueOnce(response([saved])).mockResolvedValueOnce(response([]));
  await search('Yankees');
  expect(mockFetch.mock.calls.at(-1)?.[0]).toBe('/api/account/creations?q=Yankees');
  expect(host.textContent).toContain('No matching lineups.');
  await act(async()=>button('Drafts').click());
  await search('Private draft');
  let release!: (r:Response)=>void;
  mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  await act(async()=>window.dispatchEvent(new Event('focus')));
  expect(host.textContent).toContain('Loading creations');expect(input().value).toBe('');
  expect(mockFetch.mock.calls.at(-1)?.[0]).toBe('/api/account/creations');
  await act(async()=>release(response([{...saved,title:'New owner lineup'}],'b'.repeat(64))));
  expect(input().value).toBe('');
  await act(async()=>button('Saved lineups').click());
  expect(input().value).toBe('');expect(host.textContent).toContain('New owner lineup');
  expect(host.textContent).not.toContain('Mets Legends');
});

const draft={id:saved.puzzleId.slice(-36),title:'Draft Mets',revision:3,selected:2,slots:5,updatedAt:saved.issuedAt};
function account(id:string,creations:unknown[],drafts:unknown[]){
  const accountScope=id.repeat(64);
  mockFetch.mockResolvedValueOnce(Response.json({accountId:id})).mockResolvedValueOnce(response(creations,accountScope))
    .mockResolvedValueOnce(Response.json({accountScope,drafts}));
}
it('checks the owner before reusing a saved search, rejects late results and isolates local recovery',async()=>{
  const base={title:'Draft',slots:[null,null,null],strikeLimit:3 as const},editor=draft.id.replace(/0$/,'1');
  persistDraftRecovery('a',draft.id,editor,{current:{...base,title:'Private edits'},base,revision:1,pending:null});
  account('a',[saved],[draft]);await render({cloudDraftsEnabled:true});
  account('a',[],[draft]);await search('Rays');
  expect(mockFetch.mock.calls[4]?.[0]).toBe('/api/account/creations?q=Rays');
  await act(async()=>button('Drafts').click());
  expect(host.querySelector('a[href*="recovery"]')?.getAttribute('href')).toBe('/create?draft='+draft.id+'&recovery='+editor);
  await search('Edits');
  expect(host.textContent).not.toContain(draft.title);expect(mockFetch).toHaveBeenCalledTimes(6);
  account('a',[],[draft]);
  await act(async()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  expect(input().value).toBe('Edits');expect(host.textContent).toContain('Private edits');
  await act(async()=>button('Saved lineups').click());
  expect(input().value).toBe('Rays');
  let release!:(value:Response)=>void;
  mockFetch.mockResolvedValueOnce(Response.json({accountId:'a'})).mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}))
    .mockResolvedValueOnce(Response.json({accountScope:'a'.repeat(64),drafts:[draft]}));
  await search('Reds');
  account('b',[{...saved,title:'New lineup'}],[]);
  await act(async()=>window.dispatchEvent(new Event('focus')));
  expect(mockFetch.mock.calls.at(-2)?.[0]).toBe('/api/account/creations');
  expect(mockFetch.mock.calls.at(-2)?.[1]?.headers).toEqual({'x-expected-account-id':'b'});
  await act(async()=>release(response([saved])));
  expect(input().value).toBe('');expect(host.textContent).not.toContain(saved.title);
  await act(async()=>button('Drafts').click());
  expect(input().value).toBe('');expect(host.textContent).not.toContain('Private edits');
});
it('renders listing and optional stats, exact resume and revision-bound discard after confirmation',async()=>{
  account('a',[{...saved,listed:false,plays:1,average:8}], [draft]);await render({cloudDraftsEnabled:true});
  expect(host.querySelector('.ib-line small')?.textContent).toContain('Link only · 1 play · Dec 23');
  expect(host.querySelector('.ib-line small')?.textContent).toContain('8.0');
  await act(async()=>button('Drafts').click());
  expect(host.querySelector('a[href*="?draft="]')?.getAttribute('href')).toBe('/create?draft='+draft.id);
  expect(host.textContent).toContain('2 of 5 players · Edited');
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Discard draft"]')!.click());
  await act(async()=>button('Cancel').click());
  expect(mockFetch).toHaveBeenCalledTimes(3);
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Discard draft"]')!.click());
  mockFetch.mockResolvedValueOnce(Response.json({kind:'discarded'}));
  await act(async()=>button('Confirm discard').click());
  expect(mockFetch.mock.calls.at(-1)?.[1]).toMatchObject({headers:{'x-expected-account-id':'a'},body:JSON.stringify({action:'discard',id:draft.id,revision:3})});
  expect(host.textContent).not.toContain(draft.title);
});
it('checks the same owner on filtered pagination and clears both tabs on rejection',async()=>{
  account('a',[],[draft]);await render({cloudDraftsEnabled:true});
  await act(async()=>button('Drafts').click());await search('private');
  await act(async()=>button('Saved lineups').click());
  const creations=Array.from({length:40},(_,i)=>({...saved,puzzleId:saved.puzzleId.slice(0,-2)+String(i).padStart(2,'0')}));
  const accountScope='a'.repeat(64);
  mockFetch.mockResolvedValueOnce(Response.json({accountId:'a'})).mockResolvedValueOnce(Response.json({accountScope,creations,nextCursor:'older'}))
    .mockResolvedValueOnce(Response.json({accountScope,drafts:[draft]}));
  await search('Mets');
  mockFetch.mockResolvedValueOnce(Response.json({accountId:'a'})).mockResolvedValueOnce(new Response(null,{status:409}));
  await act(async()=>button('Show older lineups').click());
  expect(mockFetch.mock.calls.at(-1)?.[0]).toBe('/api/account/creations?cursor=older&q=Mets');
  expect(mockFetch.mock.calls.at(-1)?.[1]?.headers).toEqual({'x-expected-account-id':'a'});
  expect(host.querySelector('li')).toBeNull();expect(input().value).toBe('');
  account('b',[saved],[]);
  await act(async()=>window.dispatchEvent(new Event('focus')));
  await act(async()=>button('Drafts').click());expect(input().value).toBe('');
});
it('retries failed reads, keeps direct-copy settings only for a verified owner and omits unknown listing',async()=>{
  mockFetch.mockRejectedValueOnce(new Error('offline'));await render({reportsEnabled:false,attributionEnabled:true});
  mockFetch.mockResolvedValueOnce(response([saved]));await act(async()=>button('Retry').click());
  expect(host.querySelector('li small')?.textContent).not.toMatch(/Public|Link only/);
  expect(button('Copy friend link')).toBeDefined();
  mockFetch.mockResolvedValueOnce(Response.json({alias:'Alex'}));
  await act(async()=>button('Sharing settings').click());
  expect(host.textContent).toContain('Friend link shows Alex');
  mockFetch.mockResolvedValueOnce(response([saved]));await act(async()=>window.dispatchEvent(new Event('focus')));
  expect(host.textContent).toContain('Friend link shows Alex');
  mockFetch.mockResolvedValueOnce(response([saved],'b'.repeat(64)));await act(async()=>window.dispatchEvent(new Event('focus')));
  expect(host.textContent).not.toContain('Friend link shows Alex');
  expect(button('Sharing settings').getAttribute('aria-expanded')).toBe('false');
});
it.each(['a','b'])('recovers both tabs without reissuing a failed title query for owner %s',async id=>{
  account('a',[saved],[draft]);await render({cloudDraftsEnabled:true,initialTab:'drafts'});
  await search('Mets');
  await act(async()=>button('Saved lineups').click());
  mockFetch.mockResolvedValueOnce(Response.json({accountId:'a'})).mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(new Response(null,{status:503}));
  await search('red');
  expect(mockFetch.mock.calls.slice(-2).map(call=>call[0])).toEqual(['/api/account/creations?q=red','/api/account/drafts']);
  expect(input().value).toBe('');expect(host.textContent).not.toContain(saved.title);
  await act(async()=>button('Drafts').click());
  expect(input().value).toBe('');expect(host.textContent).not.toContain(draft.title);
  account(id,[saved],[draft]);
  await act(async()=>button('Retry without saved search').click());
  expect(mockFetch.mock.calls.slice(-3).map(call=>call[0])).toEqual([
    '/api/account/session?view=identity','/api/account/creations','/api/account/drafts',
  ]);
  expect(input().value).toBe(id==='a'?'Mets':'');expect(input().readOnly).toBe(false);
  expect(host.textContent).toContain(draft.title);
  await act(async()=>button('Saved lineups').click());
  expect(input().value).toBe('');expect(host.textContent).toContain(saved.title);
});
it('closes the whole legacy library on attribution denial and ignores a pending focus response',async()=>{
  mockFetch.mockResolvedValueOnce(response([saved]));await render({reportsEnabled:false,attributionEnabled:true});
  mockFetch.mockResolvedValueOnce(Response.json({alias:'Alex'}));
  await act(async()=>button('Sharing settings').click());
  let deny!:(r:Response)=>void,refresh!:(r:Response)=>void;
  mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{deny=resolve;}));
  await act(async()=>button('Remove public name').click());
  mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{refresh=resolve;}));
  await act(async()=>window.dispatchEvent(new Event('focus')));
  const pending=mockFetch.mock.calls.at(-1)?.[1]?.signal;
  await act(async()=>deny(new Response(null,{status:404})));
  expect(pending?.aborted).toBe(true);
  expect(host.textContent).toContain('Your account changed.');
  expect(host.querySelector('li')).toBeNull();
  await act(async()=>refresh(response([saved])));
  expect(host.textContent).not.toContain(saved.title);
  expect(button('Copy friend link')).toBeUndefined();
});
it('ignores a late sharing denial from a prior account after focus has verified a new one',async()=>{
  mockFetch.mockResolvedValueOnce(response([saved]));await render({reportsEnabled:false,attributionEnabled:true});
  let deny!:(r:Response)=>void;
  mockFetch.mockImplementationOnce(()=>new Promise(resolve=>{deny=resolve;}));
  await act(async()=>button('Sharing settings').click());
  mockFetch.mockResolvedValueOnce(response([{...saved,title:'New lineup'}],'b'.repeat(64)));
  await act(async()=>window.dispatchEvent(new Event('focus')));
  await act(async()=>deny(new Response(null,{status:401})));
  expect(host.textContent).toContain('New lineup');
  expect(host.querySelector('[role="alert"]')).toBeNull();
});
it.each([401,403,404,409])('clears both tabs on a live sharing lookup denial (%i)',async status=>{
  account('a',[saved],[draft]);await render({reportsEnabled:false,attributionEnabled:true,cloudDraftsEnabled:true});
  await search('private title',false);
  mockFetch.mockResolvedValueOnce(new Response(null,{status}));
  await act(async()=>button('Sharing settings').click());
  expect(host.textContent).toContain('Your account changed.');
  expect(input().value).toBe('');expect(host.querySelector('li')).toBeNull();
  await act(async()=>button('Drafts').click());
  expect(host.textContent).not.toContain(draft.title);expect(input().readOnly).toBe(true);
});
function savedOutage(id='a',drafts:unknown[]=[draft]){
  mockFetch.mockResolvedValueOnce(Response.json({accountId:id})).mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(Response.json({accountScope:id.repeat(64),drafts}));
}
it('loads verified drafts on a direct visit and after repeated saved outages, including account changes',async()=>{
  savedOutage();await render({cloudDraftsEnabled:true,initialTab:'drafts'});
  expect(mockFetch.mock.calls.at(-1)?.[0]).toBe('/api/account/drafts');
  expect(mockFetch.mock.calls.at(-1)?.[1]?.headers).toEqual({'x-expected-account-id':'a'});
  expect(host.querySelector('a[href*="?draft="]')?.getAttribute('href')).toBe('/create?draft='+draft.id);
  await search('Not there');expect(host.textContent).toContain('No matching drafts.');
  await search('Mets');expect(host.textContent).toContain(draft.title);
  expect(mockFetch).toHaveBeenCalledTimes(3);
  await act(async()=>button('Saved lineups').click());
  expect(host.textContent).toContain('Saved lineups are temporarily unavailable.');
  expect(host.textContent).not.toContain('No saved lineups yet.');
  savedOutage();await act(async()=>button('Retry').click());
  await act(async()=>button('Drafts').click());
  expect(input().value).toBe('Mets');expect(host.textContent).toContain(draft.title);
  savedOutage('b',[{...draft,title:'New draft'}]);
  await act(async()=>window.dispatchEvent(new Event('focus')));
  expect(input().value).toBe('');expect(host.textContent).toContain('New draft');
  expect(host.textContent).not.toContain(draft.title);
});
it('drops stale saved rows on failure, preserves working drafts and retries without the failed query',async()=>{
  account('a',[saved],[draft]);await render({cloudDraftsEnabled:true});
  savedOutage();await search('red');
  expect(mockFetch.mock.calls.at(-2)?.[0]).toBe('/api/account/creations?q=red');
  expect(host.textContent).not.toContain(saved.title);expect(input().value).toBe('');
  await act(async()=>button('Drafts').click());
  expect(host.textContent).not.toContain(saved.title);expect(input().readOnly).toBe(false);
  await search('Mets');expect(host.textContent).toContain(draft.title);
  await act(async()=>button('Saved lineups').click());
  account('a',[saved],[draft]);await act(async()=>button('Retry without saved search').click());
  expect(mockFetch.mock.calls.at(-2)?.[0]).toBe('/api/account/creations');
  expect(host.textContent).toContain(saved.title);
  await act(async()=>button('Drafts').click());expect(input().value).toBe('Mets');
});
it('keeps Drafts available after a Saved timeout',async()=>{
  vi.useFakeTimers();
  try{
    mockFetch.mockResolvedValueOnce(Response.json({accountId:'a'}))
      .mockImplementationOnce((_,init)=>new Promise((_,reject)=>init?.signal?.addEventListener('abort',()=>reject(new Error('timeout')))))
      .mockResolvedValueOnce(Response.json({accountScope:'a'.repeat(64),drafts:[draft]}));
    await render({cloudDraftsEnabled:true,initialTab:'drafts'});
    expect(mockFetch.mock.calls.at(-1)?.[0]).toBe('/api/account/drafts');
    await act(async()=>vi.advanceTimersByTimeAsync(ACCOUNT_DRAFT_REQUEST_TIMEOUT_MS));
    expect(host.textContent).toContain(draft.title);expect(input().readOnly).toBe(false);
  }finally{vi.useRealTimers();}
});
it.each(['mismatch','saved401','draft409','known-scope'])('rejects inconsistent or denied ownership (%s) across both tabs',async condition=>{
  account('a',[saved],[draft]);await render({cloudDraftsEnabled:true});
  mockFetch.mockResolvedValueOnce(Response.json({accountId:'a'}))
    .mockResolvedValueOnce(condition==='saved401'?new Response(null,{status:401}):condition==='known-scope'?new Response(null,{status:503}):response([saved]))
    .mockResolvedValueOnce(condition==='draft409'?new Response(null,{status:409}):Response.json({
      accountScope:(condition==='saved401'?'a':'b').repeat(64),drafts:[draft],
    }));
  await act(async()=>window.dispatchEvent(new Event('focus')));
  expect(host.textContent).toMatch(/Sign in to view|Your account changed/);
  expect(host.querySelector('li')).toBeNull();expect(input().readOnly).toBe(true);
  await act(async()=>button('Drafts').click());
  expect(host.querySelector('li')).toBeNull();expect(input().readOnly).toBe(true);
});
it('rejects conflicting scopes on the first visit without a previously known owner',async()=>{
  mockFetch.mockResolvedValueOnce(Response.json({accountId:'a'})).mockResolvedValueOnce(response([saved]))
    .mockResolvedValueOnce(Response.json({accountScope:'b'.repeat(64),drafts:[draft]}));
  await render({cloudDraftsEnabled:true,initialTab:'drafts'});
  expect(host.textContent).toContain('Your account changed.');
  expect(host.querySelector('li')).toBeNull();expect(input().readOnly).toBe(true);
});
it('cancels delayed drafts on owner change even while Saved is offline',async()=>{
  let release!:(value:Response)=>void;
  mockFetch.mockResolvedValueOnce(Response.json({accountId:'a'})).mockResolvedValueOnce(new Response(null,{status:503}))
    .mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  await render({cloudDraftsEnabled:true,initialTab:'drafts'});
  const oldRequest=mockFetch.mock.calls.at(-1)?.[1]?.signal;
  savedOutage('b',[{...draft,title:'New draft'}]);
  await act(async()=>window.dispatchEvent(new Event('focus')));
  expect(oldRequest?.aborted).toBe(true);
  await act(async()=>release(Response.json({accountScope:'a'.repeat(64),drafts:[draft]})));
  expect(host.textContent).toContain('New draft');expect(host.textContent).not.toContain(draft.title);
});
