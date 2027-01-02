// @vitest-environment jsdom
vi.mock('next/navigation',()=>({useRouter:()=>({push:vi.fn(),refresh:vi.fn()})}));
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import { AllLineups } from './AllLineups';
import { CommunityDiscover } from './CommunityDiscover';
import { DiscoverBrowser } from './DiscoverStatus';
import { DiscoverResults } from './DiscoverResults';
import { DiscoverScoreTable } from './DiscoverScoreTable';

const readCompleted = vi.hoisted(() => vi.fn());
vi.mock('../dailyNineComparisonClient', () => ({ createBrowserDailyNineComparisonClient: () => ({ readCompleted }) }));
const owner = '123e4567-e89b-42d3-a456-426614174099';
const other = '123e4567-e89b-42d3-a456-426614174088';
const date = '2026-12-28';
const identity = {puzzleId:'daily-2026-12-28-editorial-0123abcd', puzzleDate:date, puzzleNumber:246};
const row = {identity, date, title:'Daily Nine', href:'/daily/main/'+date, status:'Play / resume'};
const custom = {puzzleId:'custom-lineup-v2-'+other, creatorKey:other, title:'Lefties', creator:'Home', plays:0, weekPlays:0,
  atBats:9, average:null, publishedAt:date+'T12:00:00Z'};
const snapshot = {accountId:owner, daily:[identity], custom:[custom.puzzleId]};
const recorded: BrowserCompletedGameHistory = {status:'ready', unreadableRecords:0, games:[
  {...identity, key:'local', mode:'Daily', rulesetVersion:'points-v4', score:31, signedPrimary:true,
    maximum:36, totalAtBats:9, atBats:[], submissionStatus:'submitted', comparisonResultId:'local-only'},
]};
const resultsUrl = '/results?dailyPuzzleId='+identity.puzzleId+'&date='+date+'&puzzleNumber=246';
const url = '/api/account/results/discover';
const check = vi.fn();
const http = vi.fn();
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  root = createRoot(host = document.createElement('div'));
  document.body.append(host);
  readCompleted.mockReset();
  check.mockReset().mockImplementation(async () => Response.json(snapshot));
  vi.stubGlobal('fetch',http.mockReset().mockImplementation(async (path:string,options:RequestInit) => {
    if (path === url) return check(options);
    if (path.startsWith('/api/community') || path === '/api/account/public-lineups') {
      return Response.json({asOf:custom.publishedAt,items:[custom],accountId:owner});
    }
    throw new Error('Unexpected request');
  }));
});
afterEach(() => { act(() => root.unmount()); host.remove(); localStorage.clear(); vi.unstubAllGlobals(); });
const render = (child: React.ReactNode, initiallyGuest = false) => act(async () => {
  root.render(<React.StrictMode><DiscoverResults initiallyGuest={initiallyGuest} origin={location.origin} cutoff="2026-12-23">
    {child}
  </DiscoverResults></React.StrictMode>);
});
const mixed = (title = '') => <AllLineups rows={[row]} filter={{order:'newest',title}} afterDate={null} throughDate={null} metrics={undefined}/>;
const official = <DiscoverScoreTable rows={[row]} history={recorded} saved={new Set([identity.puzzleId])}/>;
const link = () => host.querySelector('a.lineup-row')!;
const event = (name:string) => act(async () => { window.dispatchEvent(new Event(name)); });

it('uses one account check for mixed results and repeated search, overriding stale local progress', async () => {
  localStorage.setItem('ib:my-games:v1:account:'+owner,JSON.stringify([identity.puzzleId,custom.puzzleId].map((id,i)=>({
    id,date:i ? null:date,title:'Old',at:4,total:9,state:'active',
  }))));
  await render(mixed());
  expect(link().getAttribute('href')).toBe(resultsUrl);
  expect(host.querySelector('.lineup-primary')?.getAttribute('href')).toBe('/custom/'+custom.puzzleId);
  expect(host.textContent?.match(/Results/g)).toHaveLength(2);
  expect(host.textContent).not.toMatch(/Resume|At bat|Old/);
  await render(mixed('Left'));
  expect(check).toHaveBeenCalledOnce();
  expect(check).toHaveBeenCalledWith(expect.objectContaining({cache:'no-store',credentials:'same-origin'}));
  expect(http.mock.calls.map(call=>call[0]).sort()).toEqual([url,'/api/community?view=creators']);
});

it.each([undefined, '2026-12'])('selects an exact result on the strip and calendar (%s) with empty storage', async month => {
  await render(<DiscoverScoreTable rows={[row]} history={null} saved={new Set()}
    display={{today:date, earliest:'2026-12', ...(month ? {month} : {})}}/>);
  expect(host.querySelector('a[href^="/results?"]')?.getAttribute('href')).toBe(resultsUrl);
  expect(host.textContent).toContain('Results');
  expect(http).toHaveBeenCalledOnce();
});

it('does not mix an older guest score or comparison with a pending or different account result', async () => {
  let finish!: (r:Response) => void;
  check.mockReturnValueOnce(new Promise<Response>(resolve=>{finish=resolve;}));
  await render(official);
  expect(link().getAttribute('href')).toBe(row.href);
  expect(link().textContent).not.toMatch(/31|Results|Resume/);
  await act(async () => { finish(Response.json({...snapshot,daily:[{...identity,puzzleNumber:245}]})); });
  expect(link().getAttribute('href')).toBe(row.href);
  expect(host.textContent).not.toMatch(/31 pts|Results/);
  await event('focus');
  expect(link().getAttribute('href')).toBe(resultsUrl);
  expect(host.textContent).not.toContain('31 pts');
  expect(readCompleted).not.toHaveBeenCalled();
});

it('uses a cookieless guest hint only initially, clears on blur and discards late account reads after restoration', async () => {
  await render(official,true);
  expect(link().textContent).toContain('31 pts');
  expect(check).not.toHaveBeenCalled();
  let finish!: (r:Response) => void;
  check.mockReturnValueOnce(new Promise<Response>(resolve=>{finish=resolve;}));
  await event('blur'); await event('focus');
  expect(link().textContent).not.toMatch(/31|Results/);
  await event('pagehide');
  expect(check.mock.calls[0]![0].signal.aborted).toBe(true);
  check.mockResolvedValueOnce(Response.json({accountId:other,daily:[],custom:[]}));
  await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})); });
  await act(async () => { finish(Response.json(snapshot)); });
  expect(link().getAttribute('href')).toBe(row.href);
  expect(link().textContent).not.toMatch(/31|Results/);
  check.mockResolvedValueOnce(Response.json({error:'authentication_required'},{status:401}));
  await event('focus');
  expect(link().textContent).toContain('31 pts');
});

it('abandons a stalled response body, ignores late JSON and restores only the new owner’s hints', async () => {
  let finish!: (value:unknown) => void;
  check.mockResolvedValueOnce({ok:true, status:200, json:() => new Promise(resolve=>{finish=resolve;})});
  vi.useFakeTimers();
  try {
    await render(mixed());
    await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
    expect(check.mock.calls[0]![0].signal.aborted).toBe(true);
    expect(host.textContent).toContain('Try again');
    localStorage.setItem('ib:my-games:v1:account:'+other,JSON.stringify([
      {id:custom.puzzleId,date:null,title:'Home',at:3,total:9,state:'active'},
    ]));
    check.mockResolvedValueOnce(Response.json({accountId:other,daily:[],custom:[]}));
    await event('online');
    await act(async () => { finish(snapshot); });
    expect(host.textContent).toContain('Resume');
    expect(host.textContent).not.toMatch(/Results|Try again/);
  } finally { vi.useRealTimers(); }
});

it('keeps games usable on failure, preserves legacy history, and retries without remounting', async () => {
  const legacy = {...row,identity:{...identity,puzzleId:'daily-ed-v1-'+other},href:'/daily/editions/'+other,status:'Scored play'};
  const history: BrowserCompletedGameHistory = {...recorded,games:[...recorded.games,
    {...recorded.games[0]!, ...legacy.identity,key:'older',score:18,submissionStatus:'pending'}]};
  check.mockRejectedValueOnce(new Error('private'));
  await render(<DiscoverScoreTable rows={[row,legacy]} history={history} saved={new Set()}/>);
  expect(host.textContent).toContain('18 pts');
  expect(host.textContent).not.toMatch(/31 pts|private/);
  expect(host.querySelector('a[href="'+row.href+'"]')).toBeTruthy();
  await act(async () => { host.querySelector<HTMLButtonElement>('[role="status"] button')!.click(); });
  expect(host.querySelector('a[href="'+resultsUrl+'"]')).toBeTruthy();
  expect(host.textContent).not.toContain('Try again');
  expect(check).toHaveBeenCalledTimes(2);
});

it('applies account completions to public creator rows but never mixes the My creations owner', async () => {
  await render(<CommunityDiscover creator={other}/>);
  expect(host.textContent).toContain('Results');
  await render(<CommunityDiscover key="mine" mine/>);
  expect(host.textContent).toContain('Results');
  check.mockResolvedValueOnce(Response.json({...snapshot,accountId:other}));
  await event('blur'); await event('focus');
  expect(host.textContent).toContain('account changed');
  expect(host.textContent).not.toMatch(/Lefties|Results/);
});

it('ignores reconnect while blurred and checks the new account on return', async () => {
  await render(mixed());
  expect(host.textContent).toContain('Results');
  await event('blur');
  await event('online');
  expect(check).toHaveBeenCalledOnce();
  expect(host.textContent).not.toContain('Results');
  check.mockResolvedValueOnce(Response.json({accountId:other,daily:[],custom:[]}));
  await event('focus');
  expect(check).toHaveBeenCalledTimes(2);
  expect(host.textContent).not.toContain('Results');
});

it('discards a pending check when an initially unfocused window gains focus without a prior blur', async () => {
  let finish!: (value:Response) => void;
  check.mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}))
    .mockResolvedValueOnce(Response.json({accountId:other,daily:[],custom:[]}));
  await render(mixed());
  await event('focus');
  expect(check.mock.calls[0]![0].signal.aborted).toBe(true);
  await act(async () => { finish(Response.json(snapshot)); });
  expect(check).toHaveBeenCalledTimes(2);
  expect(host.textContent).not.toContain('Results');
});

it('protects device history when an alias has cookies or the signed cutoff is invalid', async () => {
  for (const cutoff of ['2026-12-23',false] as const) {
    await act(async () => root.render(<DiscoverResults initiallyGuest={cutoff === false}
      origin={cutoff ? 'https://canonical.example' : location.origin} cutoff={cutoff}>{official}</DiscoverResults>));
    expect(host.textContent).not.toMatch(/31 pts|Results/);
    if (cutoff) expect(host.querySelector('[role="status"] a')?.getAttribute('href')).toBe('https://canonical.example/archive');
    else expect(host.textContent).toContain('Try again');
  }
  expect(http).not.toHaveBeenCalled();
  expect(readCompleted).not.toHaveBeenCalled();
});

it('preserves guest device results on a cookieless alias without querying account data', async () => {
  await act(async () => root.render(<DiscoverResults initiallyGuest origin="https://canonical.example" cutoff="2026-12-23">
    {official}
  </DiscoverResults>));
  expect(link().textContent).toContain('31 pts');
  expect(http).not.toHaveBeenCalled();
});

it('checks each guest comparison once across focus and suppresses it after sign-in', async () => {
  const past = {puzzleId:'daily-2026-12-22-editorial-abcddcba',puzzleDate:'2026-12-22',puzzleNumber:240};
  const history: BrowserCompletedGameHistory = {...recorded,games:[...recorded.games,
    {...recorded.games[0]!, ...past,key:'past',score:18}]};
  const histogram = Array<number>(73).fill(0); histogram[36] = 1;
  readCompleted.mockResolvedValue({comparison:{completedGameCount:1,scoreHistogram:histogram,rulesetVersion:'points-v4'}});
  await render(<DiscoverScoreTable rows={[row,{...row,identity:past,date:past.puzzleDate,href:'/older'}]}
    history={history} saved={new Set()}/>,true);
  expect(host.textContent).toContain('31 pts · 100th percentile');
  expect(readCompleted).toHaveBeenCalledTimes(2);
  await event('blur');
  expect(host.textContent).not.toContain('31 pts');
  check.mockResolvedValueOnce(Response.json({error:'authentication_required'},{status:401}));
  await event('focus');
  expect(host.textContent).toContain('31 pts · 100th percentile');
  await event('blur'); await event('focus');
  expect(host.textContent).not.toContain('31 pts');
  expect(host.textContent).toContain('18 pts');
  expect(readCompleted).toHaveBeenCalledTimes(2);
});

const personal = (progressFilter:'complete'|'active', officialOnly = false) =>
  <AllLineups rows={[...Array.from({length:35}, (_,i)=>({...row,href:'/other/'+i,title:'Other '+i,
    identity:{...identity,puzzleId:'daily-ed-v1-'+String(i)}})),row]} filter={{order:'newest'}} afterDate={null}
    throughDate={null} metrics={undefined} progressFilter={progressFilter} officialOnly={officialOnly}/>;

it('matches beyond the first page, excludes missing activity, clears on account switch and skips Community on Official',async()=>{
  await render(personal('complete',true));
  expect(host.querySelectorAll('.lineup-row')).toHaveLength(1);
  expect(link().getAttribute('href')).toBe(resultsUrl);
  expect(http).toHaveBeenCalledOnce();
  await event('blur');
  expect(link()).toBeNull();
  check.mockResolvedValueOnce(Response.json({accountId:other,daily:[],custom:[]}));
  await event('focus');
  expect(link()).toBeNull();
});

it('filters both sources after verified finishes override in-progress device hints',async()=>{
  localStorage.setItem('ib:my-games:v1:account:'+owner,JSON.stringify([
    {id:identity.puzzleId,date,title:'Daily',at:1,total:9,state:'active'},
    {id:custom.puzzleId,date:null,title:'Old',at:2,total:9,state:'active'},
  ]));
  await render(personal('active'));
  expect(link()).toBeNull();
  await render(personal('complete'));
  expect(host.querySelectorAll('.lineup-row')).toHaveLength(2);
  expect(host.textContent).not.toContain('Resume');
  expect(check).toHaveBeenCalledOnce();
  await event('blur');
  check.mockResolvedValueOnce(Response.json({accountId:owner,daily:[],custom:[]}));
  await event('focus');
  await render(personal('active'));
  expect(host.querySelectorAll('.lineup-row')).toHaveLength(2);
  expect(host.textContent?.match(/Resume/g)).toHaveLength(2);
});

it('does not use a guest shortcut on failed verification or classify an untouched opening as active',async()=>{
  localStorage.setItem('ib:my-games:v1:guest',JSON.stringify([
    {id:identity.puzzleId,date,title:'Daily',at:4,total:9,state:'active'},
    {id:custom.puzzleId,date:null,title:'Only opened',at:1,total:9,state:'opened'},
  ]));
  check.mockRejectedValueOnce(new Error('offline'));
  await render(personal('active'));
  expect(link()).toBeNull();
  expect(host.textContent).toContain('Try again');
  check.mockResolvedValueOnce(Response.json({error:'authentication_required'},{status:401}));
  await event('focus');
  expect(host.querySelectorAll('.lineup-row')).toHaveLength(1);
  expect(link().textContent).toContain('Resume');
});

it('keeps the status across public source links, never leaking My creations search or stale account matches', async()=>{
  history.replaceState({},'', '/archive?tab=mine');
  try {
    await render(<DiscoverBrowser initial="" selected="mine"><CommunityDiscover controls mine /></DiscoverBrowser>);
    const choose = host.querySelector('.discover-progress select[name=status]') as HTMLSelectElement;
    const search = host.querySelector('input[type=search]') as HTMLInputElement;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(search,'Lefties');
      search.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await act(async()=>{choose.value='complete'; choose.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(location.search).toBe('?tab=mine&status=complete');
    expect(JSON.stringify(history.state)).not.toContain('Lefties');
    expect(host.querySelector('.discover-tabs a')?.getAttribute('href')).toBe('/archive?tab=all&status=complete');
    expect(host.querySelectorAll('.lineup-row')).toHaveLength(1);
    await event('blur');
    expect(host.querySelector('.lineup-row')).toBeNull();
    check.mockResolvedValueOnce(Response.json({accountId:other,daily:[],custom:[]}));
    await event('focus');
    expect(host.textContent).toContain('Your account changed');
    expect(host.querySelector('.lineup-row')).toBeNull();
  } finally { history.replaceState(null,'','/'); }
});

it('still shows verified account results when the browser blocks storage', async()=>{
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!;
  try {
    Object.defineProperty(globalThis,'localStorage',{configurable:true, get(){throw new Error('blocked');}});
    await render(personal('complete',true));
    expect(link().getAttribute('href')).toBe(resultsUrl);
    expect(host.textContent).toContain('Some progress may be missing');
    expect(host.textContent).not.toContain('Checking saved games');
  } finally { Object.defineProperty(globalThis,'localStorage',saved); }
});

it('paginates the filtered list and suppresses ambiguous shortcuts', async()=>{
  const daily = Array.from({length:36}, (_,i)=>({...identity,
    puzzleId:'daily-'+date+'-editorial-'+String(i).padStart(8,'0')}));
  const rows = daily.map((game,i)=>({...row,identity:game,href:'/game/'+i}));
  const hint = {id:daily[0]!.puzzleId,date,title:'Daily',at:4,total:9,state:'active'};
  localStorage.setItem('ib:my-games:v1:account:'+owner,JSON.stringify([hint,{...hint,state:'complete'}]));
  check.mockResolvedValueOnce(Response.json({accountId:owner,daily:daily.slice(1),custom:[]}));
  await render(<AllLineups rows={rows} filter={{order:'newest'}} afterDate={null} throughDate={null}
    metrics={undefined} progressFilter="complete" officialOnly/>);
  expect(host.querySelectorAll('.lineup-row')).toHaveLength(30);
  await act(async()=>host.querySelector('button')!.click());
  expect(host.querySelectorAll('.lineup-row')).toHaveLength(35);
  expect(host.textContent).not.toContain('More lineups');
  expect(check).toHaveBeenCalledOnce();
});

it.each(['all','community','mine'] as const)('carries only status and creator from %s to a creator page',async selected=>{
  history.replaceState({},'', '/archive?tab='+selected+'&status=complete');
  try {
    await render(<DiscoverBrowser selected={selected} initial="complete">
      {selected==='all' ? personal('complete') : <CommunityDiscover controls mine={selected==='mine'} />}
    </DiscoverBrowser>);
    expect(host.querySelector('a[href*="creator="]')?.getAttribute('href')).toBe(
      '/archive?tab=community&creator='+custom.creatorKey+'&status=complete');
  } finally { history.replaceState(null,'','/'); }
});

it.each(['community','mine','creator'])('retries %s with its source and status and no private search',async source=>{
  const creator = source==='creator' ? custom.creatorKey : null;
  const tab = source==='mine' ? 'mine' : 'community';
  const target = '/archive?tab='+tab+(creator ? '&creator='+creator : '')+'&status=active';
  history.replaceState({ibCommunityFilters:{search:'private'}},'',target);
  try {
    http.mockImplementation(async (url:string)=>url.includes('results/discover') ? Response.json(snapshot)
      : new Response('',{status:503}));
    await render(<DiscoverBrowser selected={creator ? null : tab} initial="active">
      <CommunityDiscover controls creator={creator} mine={source==='mine'} />
    </DiscoverBrowser>);
    expect(host.querySelector('p[role=status] a')?.getAttribute('href')).toBe(target);
  } finally { history.replaceState(null,'','/'); }
});

const remoteDaily={id:identity.puzzleId,date,title:'Private daily',at:3,total:9,state:'active'};
const remoteCustom={id:custom.puzzleId,date:null,title:'Private title',at:2,total:9,state:'active'};
const remote={accountId:owner,daily:[],custom:[],active:[remoteCustom,remoteDaily]};

it('finds confirmed games before paging with empty storage and never inserts link-only games or private titles',async()=>{
  check.mockResolvedValueOnce(Response.json({...remote,active:[...remote.active,
    {...remoteCustom,id:'custom-lineup-v2-'+owner,title:'Hidden'},
    {...remoteDaily,id:'daily-'+date+'-editorial-ff112233',at:7}]}));
  await render(personal('active'));
  expect(host.querySelectorAll('.lineup-row')).toHaveLength(2);
  expect(host.textContent?.match(/Resume/g)).toHaveLength(2);
  expect(host.textContent).toContain('At bat 3 of 9');
  expect(host.textContent).toContain('At bat 2 of 9');
  expect(host.textContent).not.toMatch(/Private|Hidden|At bat 7/);
  expect(localStorage.getItem('ib:my-games:v1:account:'+owner)).toBeNull();
  await render(personal('active',true));
  expect(host.querySelectorAll('.lineup-row')).toHaveLength(1);
  expect(link().getAttribute('href')).toBe(row.href);
  await render(official);
  expect(link().textContent).toContain('Resume');
  expect(check).toHaveBeenCalledOnce();
  await event('blur');
  expect(host.textContent).not.toContain('Resume');
  check.mockResolvedValueOnce(Response.json({...remote,accountId:other,active:[]}));
  await event('focus');
  expect(host.textContent).not.toContain('Resume');
});

it('keeps results on partial progress failure, retries once and reconciles device, account and finished rows',async()=>{
  localStorage.setItem('ib:my-games:v1:account:'+owner,JSON.stringify([
    {...remoteDaily,at:1},{...remoteCustom,state:'complete'}]));
  check.mockResolvedValueOnce(Response.json({...snapshot,active:null})).mockResolvedValueOnce(Response.json(remote));
  await render(mixed());
  expect(host.textContent?.match(/Results/g)).toHaveLength(2);
  await act(async()=>host.querySelector<HTMLButtonElement>('button.discover-reset')!.click());
  expect(check).toHaveBeenCalledTimes(2);
  expect(host.textContent).not.toContain('Try again');
  expect(host.textContent).toContain('At bat 3 of 9');
  expect(host.textContent?.match(/Resume/g)).toHaveLength(1);
  expect(host.textContent).toContain('Results');
});

it('matches active public Custom in Community and creator filters',async()=>{
  history.replaceState({},'', '/archive?tab=community&status=active');
  try {
    check.mockResolvedValueOnce(Response.json(remote));
    await render(<DiscoverBrowser initial="active" selected="community"><CommunityDiscover controls /></DiscoverBrowser>);
    expect(host.querySelector('.lineup-primary')?.getAttribute('href')).toBe('/custom/'+custom.puzzleId);
    expect(host.textContent).toContain('Resume');
    await render(<DiscoverBrowser initial="active" selected={null}><CommunityDiscover controls creator={other} /></DiscoverBrowser>);
    expect(host.textContent).toContain('Resume');
    expect(host.textContent).not.toContain('Private title');
  } finally { history.replaceState({},'', '/'); }
});
