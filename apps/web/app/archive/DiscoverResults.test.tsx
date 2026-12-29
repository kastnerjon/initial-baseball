// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import { AllLineups } from './AllLineups';
import { CommunityDiscover } from './CommunityDiscover';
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
