// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { rememberCompletedEdition } from '../browserCompletedGameHistory';
import { getDailyModeStorageKey } from '../dailyModeStorage';
import { dailyResultPath } from '../dailyResultNavigation';
import { rememberGame } from '../gameLibrary';
import { scopedSignedGameStorage } from '../signedGameLocalStorage';
import type { DiscoverFilter } from '../officialDiscoverQuery';
import type { RankedItem } from '../serverDiscoverHighlights';
import { DiscoverBrowser, useDiscoverStatus, type ProgressFilter } from './DiscoverStatus';
import { DiscoverResults } from './DiscoverResults';
import { RankedLineups } from './RankedLineups';

const owner = '123e4567-e89b-42d3-a456-426614174099';
const other = '123e4567-e89b-42d3-a456-426614174088';
const scope = 'f'.repeat(64);
const creatorKey = '83cc319e-d39f-46dc-b9f9-82bfcc273b17';
const custom = { puzzleId:'custom-lineup-v2-' + other, creatorKey, creator:'Ramón', title:'Lefties',
  publishedAt:'2027-01-03T12:00:00Z', atBats:4, plays:1, rank:4 };
const signed = { accountId:owner, daily:[], custom:[], active:[],
  unplayed:{ saveScope:scope, availableCustom:[custom.puzzleId], startedDaily:[] } };
function primary(n:number) {
  const puzzleDate = '2027-01-0' + n;
  const puzzleId = 'daily-' + puzzleDate + '-editorial-12345678';
  return { puzzleId, puzzleDate, puzzleNumber:n+249, title:'All Eras', primary:true, plays:4, rank:1,
    href:n===4 ? '/daily/main/' + puzzleDate : '/archive/original/' + puzzleDate + '/' + puzzleId };
}
const main = primary(4);
function edition(n:number) {
  const puzzleId = 'daily-ed-v1-907f33db-c38f-43c3-8e6b-' + String(n).padStart(12,'0');
  return { ...main, primary:false, puzzleId, href:'/daily/editions/' + puzzleId + '?date=' + main.puzzleDate };
}
const hot = (...items:RankedItem[]) => Response.json({ kind:'hot',
  items:items.map((row,i)=>({ ...row, rank:i+1, plays:items.length-i })) });
const recent = (...items:RankedItem[]) => Response.json({ kind:'recent',
  items:items.map(row=>({ ...row, rank:null, plays:null })) });
const full = [...Array.from({length:32},(_,i)=>edition(i+2)),custom];
const guest = () => Response.json({ error:'authentication_required' },{ status:401 });
const account = vi.fn(), feed = vi.fn(), http = vi.fn();
let root:ReturnType<typeof createRoot>, host:HTMLDivElement;
beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.useFakeTimers().setSystemTime(new Date('2027-01-04T16:00Z'));
  root = createRoot(host = document.createElement('div'));
  document.body.append(host);
  feed.mockReset().mockImplementation(async()=>hot(main,edition(2),edition(3),custom));
  account.mockReset().mockImplementation(async()=>Response.json(signed));
  vi.stubGlobal('fetch',http.mockReset().mockImplementation(async (url:string, options:RequestInit)=>{
    if (url==='/api/account/results/discover') return account(options);
    if (url==='/api/community?view=ranked') return feed(options);
    throw new Error('Unexpected read');
  }));
});
afterEach(()=>{
  act(()=>root.unmount());
  host.remove(); localStorage.clear(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals();
  history.replaceState(null,'','/');
});
const show = (status:ProgressFilter='', filter:Partial<DiscoverFilter>={}, initiallyGuest=false) =>
  act(async()=>root.render(<DiscoverBrowser ranked selected="hot" initial={status}>
    <DiscoverResults initiallyGuest={initiallyGuest} origin={location.origin} cutoff="2026-12-24">
      <RankedLineups filter={{order:'newest',...filter}}/>
    </DiscoverResults>
  </DiscoverBrowser>));
const links = ()=>[...host.querySelectorAll('a.lineup-row,a.lineup-primary')].map(a=>a.getAttribute('href'));
const badges = ()=>[...host.querySelectorAll('.lineup-badge')].map(b=>b.textContent);
const event = (name:string)=>act(async()=>{ window.dispatchEvent(new Event(name)); });
const reset = ()=>act(async()=>host.querySelector<HTMLButtonElement>('button.discover-reset')!.click());
const tick = (ms:number)=>act(async()=>{ await vi.advanceTimersByTimeAsync(ms); });
const restored = ()=>act(async()=>{window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
const visible = (hidden:boolean)=>act(async()=>{
  vi.spyOn(document,'hidden','get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
});

it('keeps exact results apart across same-titled editions, signed primary and Community without comparisons',async()=>{
  const named = edition(2);
  rememberCompletedEdition(localStorage,named.title,{
    puzzle:{id:named.puzzleId,puzzleDate:named.puzzleDate,puzzleNumber:named.puzzleNumber},
    rulesetVersion:'points-v4', completedAtBats:Array.from({length:9},(_,i)=>({
      pitchNumber:i+1, initials:'AB', outcome:'HR', hintsRevealed:0, wrongGuesses:0, resolution:'correct',
    })),
  });
  account.mockResolvedValueOnce(Response.json({...signed,daily:[main],custom:[custom.puzzleId]}));
  await show('complete');
  expect(links()).toEqual([dailyResultPath(main),dailyResultPath(named),'/custom/'+custom.puzzleId]);
  expect(badges()).toEqual(['#1','#2','#4']);
  expect(host.querySelector('.lineup-creator')?.getAttribute('href')).toBe('/archive?tab=community&creator='+creatorKey+'&status=complete');
  expect(host.querySelector('button[aria-label="Report Lefties"]')).toBeTruthy();
  expect(http).toHaveBeenCalledTimes(2);
  expect(feed).toHaveBeenCalledWith(expect.objectContaining({cache:'no-store',credentials:'omit',redirect:'error'}));
  expect(account).toHaveBeenCalledWith(expect.objectContaining({cache:'no-store',credentials:'same-origin'}));
});

it('clears active rows on blur and ignores old replies after switching accounts or signing out',async()=>{
  rememberGame(owner,{id:main.puzzleId,date:main.puzzleDate,title:main.title,state:'active',at:2,total:9});
  await show('active');
  expect(links()).toEqual([main.href]);
  expect(host.textContent).toContain('Resume');
  await event('blur');
  expect(links()).toEqual([]);
  let finish!:(value:Response)=>void;
  account.mockReturnValueOnce(new Promise<Response>(resolve=>{finish=resolve;}));
  await event('focus');
  expect(links()).toEqual([]);
  account.mockResolvedValueOnce(Response.json({...signed,accountId:other,active:[
    {id:custom.puzzleId,date:null,title:custom.title,state:'active',at:2,total:4},
  ]}));
  await event('focus');
  expect(account.mock.calls[1]![0].signal.aborted).toBe(true);
  await act(async()=>finish(Response.json(signed)));
  expect(links()).toEqual(['/custom/'+custom.puzzleId]);
  account.mockResolvedValueOnce(guest());
  await event('focus');
  expect(links()).toEqual([]);
  expect(feed).toHaveBeenCalledOnce();
});

it('does not treat missing guest shortcuts as a failure to check empty Unplayed storage',async()=>{
  account.mockImplementation(async()=>guest());
  await show('unplayed',{},true);
  expect(links()).toEqual([main.href]);
  expect(host.textContent).toContain('this browser');
  expect(host.textContent).not.toContain('Try again');
});

it('requires verified Unplayed evidence and excludes named, started, blocked and finished games',async()=>{
  feed.mockResolvedValueOnce(hot(main,edition(2),primary(3),primary(2),primary(1),custom));
  scopedSignedGameStorage(localStorage,scope)!.setItem(
    getDailyModeStorageKey(primary(3).puzzleDate,'points-v4',primary(3).puzzleId),'broken');
  account.mockResolvedValueOnce(Response.json({...signed,daily:[primary(2)],
    unplayed:{...signed.unplayed,startedDaily:[primary(1).puzzleId]}}));
  await show('unplayed');
  expect(account.mock.calls[0]![0].headers).toEqual({'x-ib-discover-unplayed':'1'});
  expect(links()).toEqual([main.href,'/custom/'+custom.puzzleId]);
  expect(badges()).toEqual(['#1','#6']);
  account.mockResolvedValueOnce(Response.json({...signed,unplayed:undefined}));
  await event('focus');
  expect(links()).toEqual([]);
  expect(host.textContent).toContain('Try again');
  account.mockResolvedValueOnce(guest());
  await event('focus');
  expect(links()).toEqual([main.href,primary(3).href,primary(2).href,primary(1).href]);
  expect(host.textContent).toContain('this browser');
});

it('preserves positions through paging, title, creator and date searches on one public read',async()=>{
  feed.mockResolvedValueOnce(hot(...full));
  await show('',{},true);
  expect([...host.querySelectorAll('nav a')].map(a=>a.textContent)).toEqual(['Hot','Official','Community','All']);
  expect(host.querySelector('nav [aria-current="page"]')?.textContent).toBe('Hot');
  expect(host.querySelector('.discover-pick')).toBeNull();
  expect(links()).toHaveLength(30);
  expect(host.textContent).toContain('Updated hourly');
  await reset();
  expect(links()).toHaveLength(33);
  expect(badges().at(-1)).toBe('#33');
  await show('',{title:'Eras'},true);
  expect(links()).toHaveLength(30);
  for (const filter of [{title:'RAMON'},{title:'Left'},{date:'2027-01-03'}]) {
    await show('',filter,true);
    expect(links()).toEqual(['/custom/'+custom.puzzleId]);
    expect(badges()).toEqual(['#33']);
    expect(host.textContent).toContain('1 play');
  }
  await show('',{title:'RAMON',date:main.puzzleDate},true);
  expect(links()).toEqual([]);
  expect(host.textContent).toContain('No matching lineups');
  expect(http).toHaveBeenCalledOnce();
});

it.each(['page cache','visibility','hourly'])('restores expanded Hot after %s revalidation, using fresh rows only',async kind=>{
  const scroll = vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
  feed.mockImplementation(async()=>hot(...full));
  await show();
  await reset();
  vi.stubGlobal('scrollY',1824);
  let finish!:(value:Response)=>void;
  feed.mockReturnValueOnce(new Promise<Response>(resolve=>{finish=resolve;}));
  if(kind==='page cache') { await event('pagehide'); await restored(); }
  else if(kind==='visibility') { await visible(true); await visible(false); }
  else await tick(300000);
  expect(links()).toEqual([]);
  expect(scroll).not.toHaveBeenCalled();
  vi.stubGlobal('scrollY',0);
  await act(async()=>finish(hot(...full)));
  expect(badges().at(-1)).toBe('#33');
  expect(scroll).toHaveBeenCalledWith(0,1824);
  await event('pagehide');
  feed.mockResolvedValueOnce(recent(...full.slice(0,32)));
  await restored();
  expect(links()).toHaveLength(32);
  expect(links()).not.toContain('/custom/'+custom.puzzleId);
  expect(badges()).not.toContain('#1');
});

it('restores only numeric public positions on Back, with fresh reads for each entry',async()=>{
  history.replaceState({existing:true},'','/archive?tab=hot');
  const scroll = vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
  feed.mockImplementation(async()=>hot(...full));
  await show();
  await reset();
  vi.stubGlobal('scrollY',1430);
  await event('pagehide');
  const entry=history.state;
  expect(entry.existing).toBe(true);
  expect(JSON.stringify(entry)).not.toMatch(/daily|custom|Lefties|Ramón|123e4567|All Eras/);
  await act(async()=>root.render(null));
  vi.stubGlobal('scrollY',0);
  await show();
  expect(badges().at(-1)).toBe('#33');
  expect(scroll).toHaveBeenCalledWith(0,1430);
  history.replaceState({},'');
  await event('popstate');
  expect(links()).toHaveLength(30);
  history.replaceState(entry,'');
  await event('popstate');
  expect(badges().at(-1)).toBe('#33');
  expect(feed).toHaveBeenCalledTimes(4);
});

it('ignores invalid history, works in memory during write denial and resets after a status change',async()=>{
  history.replaceState({ibRanked:{limit:1e6,y:1500}},'');
  vi.spyOn(history,'replaceState').mockImplementation(()=>{throw new Error('restricted');});
  feed.mockImplementation(async()=>hot(...full));
  function ChangeStatus(){
    const {value,change}=useDiscoverStatus()!;
    return <button id="change" onClick={()=>change(value?'':'active')}>Change status</button>;
  }
  await act(async()=>root.render(<DiscoverBrowser ranked selected="hot" initial="">
    <DiscoverResults initiallyGuest origin={location.origin} cutoff="2026-12-24">
      <ChangeStatus/><RankedLineups filter={{order:'newest'}}/>
    </DiscoverResults>
  </DiscoverBrowser>));
  expect(links()).toHaveLength(30);
  await reset();
  const creator=()=>host.querySelector<HTMLAnchorElement>('.lineup-creator')!;
  creator().focus();
  await event('pagehide');
  await restored();
  expect(document.activeElement).toBe(creator());
  const toggle=()=>act(async()=>host.querySelector<HTMLButtonElement>('#change')!.click());
  await toggle();
  expect(links()).toEqual([]);
  await toggle();
  expect(links()).toHaveLength(30);
});

it('restores Unplayed only for the verified owner and drops removed games',async()=>{
  const scroll = vi.spyOn(window,'scrollTo').mockImplementation(()=>{});
  const items = Array.from({length:33},(_,i)=>({...custom,puzzleId:custom.puzzleId.slice(0,-2)+String(i).padStart(2,'0')}));
  const availableCustom=items.map(row=>row.puzzleId);
  const state={...signed,unplayed:{...signed.unplayed,availableCustom}};
  account.mockImplementation(async()=>Response.json(state));
  feed.mockImplementation(async()=>hot(...items));
  await show('unplayed');
  expect(links()).toHaveLength(30);
  await reset();
  expect(links()).toHaveLength(33);
  vi.stubGlobal('scrollY',1660);
  await event('blur');
  vi.stubGlobal('scrollY',0);
  await event('pagehide');
  expect(history.state).toBeNull();
  let finish!:(value:Response)=>void;
  account.mockReturnValueOnce(new Promise<Response>(resolve=>{finish=resolve;}));
  await restored();
  expect(links()).toEqual([]);
  expect(scroll).not.toHaveBeenCalled();
  await act(async()=>finish(Response.json({...state,custom:[availableCustom[0]]})));
  expect(links()).toHaveLength(32);
  expect(badges()).toEqual(items.slice(1).map((_,i)=>'#'+(i+2)));
  expect(scroll).toHaveBeenCalledWith(0,1660);
  scroll.mockClear();
  vi.stubGlobal('scrollY',1700);
  await event('blur');
  account.mockResolvedValueOnce(Response.json({...state,accountId:other}));
  await event('focus');
  expect(links()).toHaveLength(30);
  expect(scroll).not.toHaveBeenCalled();
});

it('moves keyboard focus to the first added row and preserves it through a failed read and retry',async()=>{
  feed.mockImplementation(async()=>hot(...full));
  await show();
  host.querySelector<HTMLButtonElement>('button.discover-reset')!.focus();
  await reset();
  expect(document.activeElement).toBe(host.querySelectorAll('li a')[30]);
  await event('pagehide');
  feed.mockResolvedValueOnce(new Response(null,{status:503}));
  await restored();
  expect(links()).toEqual([]);
  await reset();
  expect(links()).toHaveLength(33);
  expect(document.activeElement).toBe(host.querySelectorAll('li a')[30]);
});

it('retires a timed-out request, retries, and never presents stale hourly counts on Recent',async()=>{
  let finish!:(value:Response)=>void;
  feed.mockReturnValueOnce(new Promise<Response>(resolve=>{finish=resolve;}));
  await show('',{},true);
  await tick(5600);
  expect(feed.mock.calls[0]![0].signal.aborted).toBe(true);
  expect(host.textContent).toContain('Try again');
  await reset();
  expect(badges()).toEqual(['#1','#2','#3','#4']);
  await act(async()=>finish(recent()));
  expect(links()).toHaveLength(4);
  feed.mockResolvedValueOnce(recent(custom));
  await tick(300000);
  expect(feed).toHaveBeenCalledTimes(3);
  expect(links()).toEqual(['/custom/'+custom.puzzleId]);
  expect(host.textContent).toContain('Recent lineups');
  expect(badges()).toEqual(['4']);
  expect(host.textContent).toContain('4 at-bats');
  expect(host.textContent).not.toMatch(/plays?|Updated hourly|24 hours|#1/);
});

it.each(['2027-01-04T16:04:59Z','2027-01-04T16:59:59Z','2027-01-05T07:59:59Z'])(
  'refreshes a response crossing snapshot expiry, an hour or Pacific midnight, from %s',async start=>{
  vi.setSystemTime(new Date(start));
  let finish!:(value:Response)=>void;
  feed.mockReturnValueOnce(new Promise<Response>(resolve=>{finish=resolve;})).mockResolvedValueOnce(recent());
  await show('',{},true);
  await tick(1100);
  await act(async()=>finish(hot(main,custom)));
  await tick(4000);
  expect(feed).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain('No public lineups yet');
  expect(links()).toEqual([]);
});

it('clears on background and page-cache entry and rechecks retired links when restored',async()=>{
  await show();
  const visibility = vi.spyOn(document,'hidden','get').mockReturnValue(true);
  const change = ()=>act(async()=>{document.dispatchEvent(new Event('visibilitychange'));});
  await change();
  expect(links()).toEqual([]);
  expect(feed).toHaveBeenCalledOnce();
  visibility.mockReturnValue(false);
  feed.mockResolvedValueOnce(recent(custom));
  await change();
  expect(links()).toEqual(['/custom/'+custom.puzzleId]);
  await event('pagehide');
  expect(links()).toEqual([]);
  feed.mockResolvedValueOnce(new Response(null,{status:503}));
  await act(async()=>{window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  expect(links()).toEqual([]);
  expect(host.textContent).toContain('Try again');
  await reset();
  expect(links()).toHaveLength(4);
});

it('labels the Hot window and shows only verified lifetime counts after a Recent refresh',async()=>{
  await show();
  expect(host.textContent).toContain('4 plays in 24h');
  feed.mockImplementation(()=>recent({...main,lifetimePlays:0},edition(2),{...custom,lifetimePlays:1}));
  await restored();
  expect(host.textContent).toContain('0 plays');
  expect(host.textContent).toContain('1 play');
  expect(host.textContent?.match(/\bplays?\b/g)).toHaveLength(2);
  expect(host.textContent).not.toMatch(/24h|Updated hourly/);
});
