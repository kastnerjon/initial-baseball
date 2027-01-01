// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { rememberGame } from '../gameLibrary';
import { getDailyModeStorageKey } from '../dailyModeStorage';
import { scopedSignedGameStorage } from '../signedGameLocalStorage';
import { DiscoverBrowser, type ProgressFilter } from './DiscoverStatus';
import { DiscoverResults } from './DiscoverResults';
import { CommunityDiscover } from './CommunityDiscover';
import { AllLineups } from './AllLineups';

const owner = '123e4567-e89b-42d3-a456-426614174099';
const other = '123e4567-e89b-42d3-a456-426614174088';
const custom = 'custom-lineup-v2-' + other;
const scope = 'f'.repeat(64);
const signed = {accountId:owner, daily:[], custom:[], active:[],
  unplayed:{saveScope:scope, availableCustom:[custom], startedDaily:[]}};
const guest = () => Response.json({error:'authentication_required'},{status:401});
function daily(n: number) {
  const date = new Date(Date.UTC(2027,0,n)).toISOString().slice(0,10);
  return { date, title:'Game '+n, href:'/daily/main/'+date, status:'Play / resume',
    identity:{puzzleDate:date,puzzleNumber:n+249,puzzleId:'daily-'+date+'-editorial-0123abcd'} };
}
const http = vi.fn();
const account = vi.fn();
let root: ReturnType<typeof createRoot>, host: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  root = createRoot(host = document.createElement('div'));
  document.body.append(host);
  account.mockReset().mockImplementation(async()=>Response.json(signed));
  vi.stubGlobal('fetch', http.mockReset().mockImplementation(async (url:string, init:RequestInit) =>
    url === '/api/account/results/discover' ? account(init) : Response.json({
      asOf:'2027-02-20T12:00:00Z', items:[{puzzleId:custom,creatorKey:other,creator:'Sam',title:'Lefties',atBats:3,
        publishedAt:'2027-02-19T12:00:00Z',plays:0,weekPlays:0,average:null}],
    })));
});
afterEach(() => {
  act(()=>root.unmount()); host.remove(); localStorage.clear(); history.replaceState(null,'','/');
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});
const ids = () => [...host.querySelectorAll('a.lineup-row,a.lineup-primary')].map(a=>a.getAttribute('href'));
const render = (rows: ReturnType<typeof daily>[], pick=false, all=false, initial:ProgressFilter='unplayed', initiallyGuest=true) =>
  act(async()=>root.render(<DiscoverBrowser selected={all?'all':'official'} initial={initial} pick={pick}>
    <DiscoverResults initiallyGuest={initiallyGuest} origin={location.origin} cutoff="2026-12-24">
      <AllLineups progressFilter={pick ? 'unplayed' : initial} rows={rows} metrics={undefined} officialOnly={!all}
        filter={{order:'newest'}} afterDate={null} throughDate={null}/>
    </DiscoverResults>
  </DiscoverBrowser>));
const event = (name:string) => act(async()=>{window.dispatchEvent(new Event(name));});

it('uses all eligible games before paging, draws beyond 30 and skips the last choice on another pick',async()=>{
  const rows = Array.from({length:34},(_,i)=>daily(i+1));
  await render(rows);
  expect(ids()).toHaveLength(30);
  expect(host.textContent).toContain('34 unplayed games');
  vi.spyOn(Math,'random').mockReturnValue(0.999);
  await render(rows,true);
  expect(ids()).toEqual([daily(1).href]);
  await act(async()=>host.querySelector<HTMLButtonElement>('button.discover-reset')!.click());
  expect(ids()).toEqual([daily(2).href]);
  expect(http).toHaveBeenCalledOnce();
  expect(account.mock.calls[0]?.[0].headers).toEqual({'x-ib-discover-unplayed':'1'});
  await render(rows);
  await act(async()=>host.querySelector<HTMLButtonElement>('button.discover-reset')!.click());
  expect(ids()).toHaveLength(34);
});

it('skips unsynced dates, terminal/expired checkpoints, completed games, saved hints and unverifiable editions',async()=>{
  const [one,two,three,four,five] = [daily(1),daily(2),daily(3),daily(4),daily(5)] as const;
  account.mockResolvedValueOnce(Response.json({...signed,daily:[one.identity],custom:[custom],
    unplayed:{...signed.unplayed,startedDaily:[two.identity.puzzleId]}}));
  scopedSignedGameStorage(localStorage,scope)!.setItem(getDailyModeStorageKey(three.date,'points-v4',three.identity.puzzleId),'broken');
  localStorage.setItem('ib:my-games:v1:account:'+owner,JSON.stringify([{id:four.identity.puzzleId,date:four.date,
    title:four.title,state:'active',at:2,total:9}]));
  await render([daily(0),one,two,three,four,five,{...daily(6),status:'Scored play'}],true,true);
  expect(ids()).toEqual([five.href]);
  expect(host.textContent).not.toContain('Pick another');
});

it.each([1,2])('keeps a first hint local until the account confirms play at bat %i',async at=>{
  const game = daily(1);
  const id = game.identity.puzzleId;
  const entry = {id, date:game.date, title:game.title, total:9, at:1, state:'active' as const};
  const view = async (filter: 'active'|'unplayed', pick=false) => {
    act(()=>root.render(null));
    await render([game], pick, false, filter, false);
  };

  // A first hint creates the local library entry and private save without an account checkpoint.
  rememberGame(owner,entry);
  const key = getDailyModeStorageKey(game.date,'points-v4',id);
  scopedSignedGameStorage(localStorage,scope)!.setItem(key,JSON.stringify({atBatState:{revealCount:1}}));
  await view('active');
  expect(ids()).toEqual([game.href]);
  expect(host.textContent).toContain('Resume');
  await view('unplayed',true);
  expect(ids()).toEqual([]);

  // Same account in a second browser with no local state.
  act(()=>root.render(null));
  localStorage.clear();
  await view('active');
  expect(ids()).toEqual([]);
  await view('unplayed',true);
  expect(ids()).toEqual([game.href]);
  expect(host.textContent).toContain('Other devices see progress after your first guess or Give Up');

  // First strike stays at bat 1. Giving up advances to at bat 2.
  account.mockImplementation(async()=>Response.json({...signed,active:[{...entry,at}],
    unplayed:{...signed.unplayed,startedDaily:[id]}}));
  await view('unplayed',true);
  expect(ids()).toEqual([]);
  await view('active');
  expect(ids()).toEqual([game.href]);
  expect(host.textContent).toContain('At bat '+at+' of 9');
});

it('uses only exact guest Daily storage including the old date key, never a Custom cookie or themed guess',async()=>{
  account.mockResolvedValueOnce(guest());
  const old = daily(-9), today = daily(1);
  localStorage.setItem(getDailyModeStorageKey(old.date,'points-v4'),'invalid');
  scopedSignedGameStorage(localStorage,'guest')!.setItem(getDailyModeStorageKey(today.date,'points-v4',today.identity.puzzleId),'saved');
  await render([old,today,daily(2),{...daily(3),status:'Scored play'}],true,true,'');
  expect(ids()).toEqual([daily(2).href]);
  expect(host.textContent).toContain('this browser');
});

it('hides private choices immediately on departure and never reuses them for another player',async()=>{
  await render([daily(1)],false,true);
  expect(ids()).toContain('/custom/'+custom);
  await event('blur');
  expect(ids()).toEqual([]);
  account.mockResolvedValueOnce(Response.json({...signed,accountId:other,unplayed:null}));
  await event('focus');
  expect(ids()).toEqual([]);
  expect(host.textContent).toContain('Try again');
});

it.each([undefined, null, { ...signed.unplayed, availableCustom:['other'] }])('fails closed on missing or invalid evidence %s',async unplayed=>{
  account.mockResolvedValueOnce(Response.json({...signed,unplayed}));
  await render([daily(1)],true,true);
  expect(ids()).toEqual([]);
});

it('does not turn corrupt or inaccessible browser storage into an unplayed game',async()=>{
  localStorage.setItem('ib:my-games:v1:account:'+owner,'{');
  await render([daily(1)],true,true);
  expect(ids()).toEqual([]);
  vi.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw new Error('blocked');});
  await event('focus');
  expect(ids()).toEqual([]);
});

it('keeps a confirmed game from the other source when one read is incomplete and offers one retry',async()=>{
  account.mockResolvedValueOnce(Response.json({...signed,unplayed:{...signed.unplayed,startedDaily:null}}));
  await render([daily(1)],true,true);
  expect(ids()).toEqual(['/custom/'+custom]);
  expect(host.textContent).toContain('couldn’t be checked');
  await event('blur');
  account.mockResolvedValueOnce(Response.json({...signed,active:null}));
  await event('focus');
  expect(ids()).toEqual([]);
  expect(host.textContent?.match(/Try again/g)).toHaveLength(1);
});

it('explains incompatible statuses, own creations and guest-only Community without drawing', async()=>{
  const show = async (tab:'community'|'mine', status: ProgressFilter) => {
    history.replaceState({},'', '/archive?tab='+tab+'&status='+status);
    await act(async()=>root.render(<DiscoverBrowser selected={tab} initial={status}>
      <DiscoverResults initiallyGuest={false} origin={location.origin} cutoff="2026-12-24">
        <CommunityDiscover controls />
      </DiscoverResults>
    </DiscoverBrowser>));
  };
  for (const status of ['active','complete'] as const) {
    await show('community', status);
    expect(host.querySelector<HTMLButtonElement>('.discover-pick')!.disabled).toBe(true);
    expect(host.textContent).toContain('Choose All statuses or Unplayed');
  }
  account.mockResolvedValueOnce(guest());
  await show('community','unplayed');
  expect(host.textContent).toContain('Sign in to check Community games');
  expect(ids()).toEqual([]);
  await show('mine','unplayed');
  expect(host.querySelector<HTMLButtonElement>('.discover-pick')!.disabled).toBe(true);
  expect(host.textContent).toContain('own lineups are excluded');
});

it('keeps Community filters and byline on a pick and returns without putting a title or ID in the URL',async()=>{
  history.replaceState({},'', '/archive?tab=community&status=unplayed');
  await act(async()=>root.render(<DiscoverBrowser initial="unplayed" selected="community">
    <DiscoverResults initiallyGuest={false} origin={location.origin} cutoff="2026-12-24">
      <CommunityDiscover controls />
    </DiscoverResults>
  </DiscoverBrowser>));
  const press = () => act(async()=>{ host.querySelector<HTMLButtonElement>('.discover-pick')!.click(); });
  await press();
  expect(host.textContent).toContain('Your pick');
  expect(host.textContent).toContain('Based on this account');
  expect(host.textContent).toContain('may open in preview');
  expect(ids()).toContain('/custom/'+custom);
  expect(host.querySelector('a[href*="creator="]')?.getAttribute('href')).toContain('&status=unplayed');
  await press();
  expect(host.textContent).not.toContain('Your pick');
  expect(location.search).toBe('?tab=community&status=unplayed');
  expect(http).toHaveBeenCalledTimes(2);
});

it('keeps a verified Daily pick and discloses a failed public directory in All',async()=>{
  http.mockImplementation(async(url:string, init:RequestInit) => url === '/api/account/results/discover'
    ? account(init) : new Response(null,{status:503}));
  await render([daily(1)],true,true);
  expect(ids()).toEqual([daily(1).href]);
  expect(host.textContent).toContain('Some games couldn’t be checked');
  expect(host.textContent).toContain('Based on this account');
  expect(host.textContent).toContain('Try again');
});
