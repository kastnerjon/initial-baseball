import { describe, expect, it, vi } from 'vitest';
import { createCustomLineupV2BrowserTransport } from './customLineupV2BrowserTransport';

const ID = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const pitches = (n: number) => Array.from({length:n},(_,i)=>({
  pitchNumber:i+1,initials:'P'+(i+1),
}));
const fact = (i:number) => ({pitchNumber:i+1,initials:'P'+(i+1),
  outcome:'HR',hintsRevealed:0,wrongGuesses:0,resolution:'correct'});
const hint = {slot:1,hintType:'main_decade',hintLabel:'Decade',hintValue:'1980s'};
const bundle = (pitchNumber:number, hints:unknown[]=[]) => ({
  pitchNumber,revealedCount:hints.length,hints,checkpoints:[],
});
const opening = (n:number, strikeLimit:1|2|3=3) => ({
  attemptMode:'reserved',puzzleId:ID,rulesetVersion:'points-v4',strikeLimit,
  atBats:pitches(n),progressionToken:'signed-start',hintBundle:bundle(1),
  attemptProgress:{strikeCount:0,completedAtBats:[]},
});
const reveal = {
  playerId:'ibp_'+'a'.repeat(20),displayName:'Correct Player',
  playerType:'hitter',primaryPosition:'LF',yearsPlayedDisplay:'1990–2000',teamIds:['NYM'],
  career:{lines:[{kind:'hitter',stats:{HR:42}}]},seasons:[],
};
const correct = {kind:'correct',outcome:'HR',revealedCount:0,source:'initials'};
const ok = (x:unknown) => Response.json(x);
const err = (status:number,error:string) => Response.json({error},{status});
// The ordinary transport contract tests use an immediately granted lock.
type BootstrapLocks = NonNullable<Parameters<typeof createCustomLineupV2BrowserTransport>[1]>;
const immediateLocks = {
  request: async (_name: string, _options: {mode:'exclusive'}, task: () => Promise<unknown>) => task(),
} as unknown as BootstrapLocks;
function setup(replies:Response[], localHints=false) {
  const request=vi.fn(async (_url:string,_init:RequestInit)=>{
    const response=replies.shift();
    if(!response)throw Error('No reply');
    return response;
  });
  return {request,client:createCustomLineupV2BrowserTransport(request, immediateLocks, localHints)};
}
const URL='/api/custom-lineup/challenges/'+ID+'/attempt/';

describe('Custom Lineup v2 strict browser transport, 1–10',()=>{
  it.each([1,5,9,10])('loads N=%i redacted opening through same-origin POST',async n=>{
    const s=setup([ok({...opening(n),PRIVATE_EXTRA:'PRIVATE_SECRET'})]);
    expect(await s.client.bootstrap(ID)).toEqual(opening(n));
    expect(s.request).toHaveBeenCalledWith(URL+'bootstrap',{
      method:'POST',credentials:'same-origin',signal:expect.any(AbortSignal),
    });
    expect(JSON.stringify(s.request.mock.calls)).not.toContain('attemptId');
  });

  it('rejects a changed immutable strike limit across successful bootstraps',async()=>{
    const s=setup([ok(opening(2,1)),ok(opening(2,2)),ok(opening(2,1))]);
    await expect(s.client.bootstrap(ID)).resolves.toMatchObject({strikeLimit:1});
    await expect(s.client.bootstrap(ID)).rejects.toMatchObject({kind:'invalid_response'});
    // A malformed second response must not overwrite the authoritative first cap.
    await expect(s.client.bootstrap(ID)).resolves.toMatchObject({strikeLimit:1});
    expect(s.request).toHaveBeenCalledTimes(3);
  });

  it('accepts repeated bootstraps when the immutable strike limit agrees',async()=>{
    const s=setup([ok(opening(2,2)),ok(opening(2,2))]);
    await s.client.bootstrap(ID);
    expect(await s.client.bootstrap(ID)).toMatchObject({strikeLimit:2});
  });

  it.each([1,5,9,10])('restores N=%i accepted signed depth/strikes at current batter',async n=>{
    const pre=Math.min(n-1,2);
    const expected={
      ...opening(n),progressionToken:'signed-progressed',
      hintBundle:bundle(pre+1,[hint]),
      attemptProgress:{strikeCount:2,completedAtBats:Array.from({length:pre},(_,i)=>fact(i))},
    };
    const s=setup([ok(expected)]);
    expect(await s.client.bootstrap(ID)).toEqual(expected);
  });

  it.each([1,5,9,10])('reads N=%i completed terminal facts without a live token',async n=>{
    const data={attemptMode:'completed',strikeLimit:3,atBats:pitches(n),
      completedAtBats:Array.from({length:n},(_,i)=>fact(i)),
      revision:n,completedAt:'2026-10-15T12:00:00Z',PRIVATE_ANSWER:'hidden'};
    const s=setup([ok(data)]);
    const actual=await s.client.bootstrap(ID);
    expect(actual).toEqual({
      attemptMode:'completed',strikeLimit:3,atBats:data.atBats,
      completedAtBats:data.completedAtBats,revision:n,completedAt:data.completedAt,
    });
    expect(actual).not.toHaveProperty('progressionToken');
    expect(JSON.stringify(actual)).not.toContain('PRIVATE_ANSWER');
  });

  it('recovers only authorized completed names with local-hint opt-in',async()=>{
    const completed={attemptMode:'completed',strikeLimit:3,atBats:pitches(1),
      completedAtBats:[fact(0)],revision:1,completedAt:'2026-10-15T12:00:00Z',
      resolvedAnswers:{1:'Resolved Player'}};
    expect(await setup([ok(completed)],true).client.bootstrap(ID)).toEqual(completed);
    for(const resolvedAnswers of [{2:'Future Player'},{1:''},{1:{playerId:'private'}}]) {
      await expect(setup([ok({...completed,resolvedAnswers})],true).client.bootstrap(ID))
        .rejects.toMatchObject({kind:'invalid_response'});
    }
    await expect(setup([ok(completed)]).client.bootstrap(ID)).rejects.toMatchObject({kind:'invalid_response'});
  });

  it('allows a noncompetitive creator preview but no attempt-progress authority',async()=>{
    const creator={...opening(3),attemptMode:'creator_preview'};
    const {attemptProgress:_ignored,...visible}=creator;
    const s=setup([ok(visible)]);
    expect(await s.client.bootstrap(ID)).toEqual(visible);
    const broken=setup([ok(creator)]);
    await expect(broken.client.bootstrap(ID)).rejects.toMatchObject({kind:'invalid_response'});
  });

  it('never accepts fake future hints, wrong batter counts, unauthorized checkpoints or bad facts',async()=>{
    const base=opening(5);
    for(const mutated of [
      {...base,atBats:pitches(11)},
      {...base,puzzleId:'other'},
      {...base,hintBundle:bundle(2)},
      {...base,hintBundle:{...bundle(1),checkpoints:[{revealedCount:1,progressionToken:'future'}]}},
      {...base,hintBundle:{...bundle(1),hints:[hint]}},
      {...base,attemptProgress:{...base.attemptProgress,completedAtBats:[fact(0)]}},
      {...base,attemptProgress:{...base.attemptProgress,completedAtBats:[{...fact(0),initials:'BAD'}]}},
      {...base,attemptProgress:{...base.attemptProgress,strikeCount:3}},
      {...base,strikeLimit:null}, {...base,strikeLimit:'2'},
      {...base,strikeLimit:0}, {...base,strikeLimit:4},
    ]){
      const s=setup([ok(mutated)]);
      await expect(s.client.bootstrap(ID)).rejects.toMatchObject({kind:'invalid_response'});
    }
  });

  it.each([1,2,3] as const)('validates cap-%i active and completed K history on bootstrap',async cap=>{
    const k={...fact(0),outcome:'K',wrongGuesses:cap,resolution:'strikeout'};
    const saved={...opening(2,cap),hintBundle:bundle(2),
      attemptProgress:{strikeCount:0,completedAtBats:[k]}};
    const s=setup([ok({...saved,UNRELEASED_ANSWER:'SECRET'})]);
    expect(await s.client.bootstrap(ID)).toEqual(saved);
    const completed={attemptMode:'completed',strikeLimit:cap,atBats:pitches(1),
      completedAtBats:[k],revision:cap,completedAt:'2026-10-15T12:00:00Z'};
    expect(await setup([ok(completed)]).client.bootstrap(ID)).toEqual(completed);
    for (const wrong of [1,2,3].filter(x=>x!==cap)) {
      await expect(setup([ok({...saved,attemptProgress:{strikeCount:0,
        completedAtBats:[{...k,wrongGuesses:wrong}]}})]).client.bootstrap(ID))
        .rejects.toMatchObject({kind:'invalid_response'});
    }
    if(cap<3) {
      await expect(setup([ok({...opening(2,cap),attemptProgress:{
        strikeCount:cap,completedAtBats:[]}})]).client.bootstrap(ID))
        .rejects.toMatchObject({kind:'invalid_response'});
    }
  });

  it.each([1,2,3] as const)('uses only bootstrapped cap-%i for terminal receipts',async cap=>{
    const k={kind:'strikeout',outcome:'K',revealedCount:0,
      strikeCount:cap,source:'strikeout'};
    const terminal={kind:'terminal',result:k,reveal,progressionToken:'signed-end',
      revision:cap,completed:true,hintBundle:null};
    const s=setup([ok(opening(1,cap)),ok(terminal)]);
    await s.client.bootstrap(ID);
    const result=await s.client.resolve(ID,'signed-start',1,1,{giveUp:true});
    expect(result).toMatchObject({kind:'terminal',result:k});
    for(const wrong of [1,2,3].filter(x=>x!==cap)) {
      const invalid=setup([ok(opening(1,cap)),ok({...terminal,result:{...k,strikeCount:wrong}})]);
      await invalid.client.bootstrap(ID);
      await expect(invalid.client.resolve(ID,'signed-start',1,1,{giveUp:true}))
        .rejects.toMatchObject({kind:'invalid_response'});
    }
    const bad=setup([ok(opening(1,cap)),ok({kind:'incorrect',strikeCount:cap,
      revision:1,progressionToken:'signed-wrong'})]);
    await bad.client.bootstrap(ID);
    await expect(bad.client.resolve(ID,'signed-start',1,1,{giveUp:true}))
      .rejects.toMatchObject({kind:'invalid_response'});
  });

  it('refuses any resolve before a valid issued bootstrap and makes no network call',async()=>{
    const s=setup([]);
    await expect(s.client.resolve(ID,'signed-start',1,1,{giveUp:true}))
      .rejects.toMatchObject({kind:'invalid_request'});
    expect(s.request).not.toHaveBeenCalled();
  });
  it('requests signed single hints and validates returned shape',async()=>{
    const data={hint:{hintType:'main_decade',hintLabel:'Decade',hintValue:'1980s'},
      progressionToken:'signed-hint',revision:3,privateAnswer:'PRIVATE_ANSWER'};
    const s=setup([ok(data)]);
    expect(await s.client.revealHint(ID,'signed-current')).toEqual({
      hint:data.hint,progressionToken:'signed-hint',revision:3,
    });
    expect(s.request).toHaveBeenCalledWith(URL+'hint',{
      method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},
      body:JSON.stringify({progressionToken:'signed-current'}),
    });
    const failure=setup([ok({...data,hint:{...data.hint,hintValue:''}})]);
    await expect(failure.client.revealHint(ID,'signed-current'))
      .rejects.toMatchObject({kind:'invalid_response'});
  });

  it('accepts incorrect and terminal results with exact N=1/10 next-batter invariant',async()=>{
    const result={kind:'terminal',result:correct,
      reveal:{...reveal,privateAnswer:'PRIVATE_ANSWER'},
      progressionToken:'signed-next',revision:1,completed:false,
      hintBundle:bundle(2)};
    const s=setup([ok(opening(10)),ok({kind:'incorrect',strikeCount:1,revision:1,
      progressionToken:'signed-wrong'}),ok(result)]);
    await s.client.bootstrap(ID);
    expect(await s.client.resolve(ID,'signed-open',1,10,{submittedPlayerId:reveal.playerId}))
      .toEqual({kind:'incorrect',strikeCount:1,revision:1,progressionToken:'signed-wrong'});
    const terminal=await s.client.resolve(ID,'signed-wrong',1,10,{submittedPlayerId:reveal.playerId});
    expect(terminal.kind).toBe('terminal');
    expect(JSON.stringify(terminal)).not.toContain('PRIVATE_ANSWER');
    expect(s.request).toHaveBeenLastCalledWith(URL+'resolve',{
      method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-ib-card':'expanded-v1'},
      body:JSON.stringify({progressionToken:'signed-wrong',submittedPlayerId:reveal.playerId}),
    });
    const final=setup([ok(opening(1)),ok({...result,completed:true,hintBundle:null})]);
    await final.client.bootstrap(ID);
    expect((await final.client.resolve(ID,'signed-last',1,1,{giveUp:true})).kind).toBe('terminal');
    const wrongFinal=setup([ok(opening(1)),ok({...result,completed:false,hintBundle:null})]);
    await wrongFinal.client.bootstrap(ID);
    await expect(wrongFinal.client.resolve(ID,'signed-last',1,1,{giveUp:true}))
      .rejects.toMatchObject({kind:'invalid_response'});
  });

  it('blocks forged out-of-range requests before network and rejects missing next-batter bundle',async()=>{
    const s=setup([]);
    for(const [pitch,n] of [[0,1],[11,10],[1,0],[1,11]] as const){
      await expect(s.client.resolve(ID,'signed',pitch,n,{giveUp:true}))
        .rejects.toMatchObject({kind:'invalid_request'});
    }
    await expect(s.client.resolve(ID,'signed',1,10,{submittedPlayerId:'A R'}))
      .rejects.toMatchObject({kind:'invalid_request'});
    await expect(s.client.bootstrap('daily-1')).rejects.toMatchObject({kind:'invalid_request'});
    expect(s.request).not.toHaveBeenCalled();
    const result={kind:'terminal',result:correct,reveal,progressionToken:'signed-next',
      revision:1,completed:false,hintBundle:null};
    const invalidNext=setup([ok(opening(10)),ok(result)]);
    await invalidNext.client.bootstrap(ID);
    await expect(invalidNext.client.resolve(ID,'signed-current',1,10,{giveUp:true}))
      .rejects.toMatchObject({kind:'invalid_response'});
  });

  it('submits bodyless, accepts exact replay, and handles disabled/conflict/provider errors',async()=>{
    const s=setup([ok({status:'created',hidden:'PRIVATE'}),ok({status:'existing'})]);
    expect(await s.client.submit(ID)).toBe('created');
    expect(await s.client.submit(ID)).toBe('existing');
    expect(s.request).toHaveBeenCalledWith(URL+'submit',{
      method:'POST',credentials:'same-origin',signal:expect.any(AbortSignal),
    });
    for(const [status,error,kind] of [
      [404,'not_found','not_found'],[403,'forbidden','invalid_credential'],
      [409,'conflict','conflict'],[409,'completed','completed'],
      [503,'session_unavailable','unavailable'],
    ] as const){
      const client=setup([err(status,error)]).client;
      await expect(client.bootstrap(ID)).rejects.toMatchObject({kind});
    }
    await expect(setup([ok({status:'unknown'})]).client.submit(ID))
      .rejects.toMatchObject({kind:'invalid_response'});
    await expect(setup([]).client.submit(ID)).rejects.toMatchObject({kind:'unavailable'});
  });
});


describe('Custom Lineup v2 cross-tab first-bootstrap coordination (#470)', () => {
  function locks() {
    const tails = new Map<string, Promise<void>>();
    const request = vi.fn(async (name: string, _options: {mode:'exclusive'},
      action: () => Promise<unknown>) => {
      const previous = tails.get(name) ?? Promise.resolve();
      let unlock!: () => void;
      const current = new Promise<void>(resolve => { unlock = resolve; });
      tails.set(name, current);
      await previous;
      try { return await action(); }
      finally {
        unlock();
        if (tails.get(name) === current) tails.delete(name);
      }
    });
    return { request } as unknown as BootstrapLocks;
  }

  it('serializes two tabs until the first Set-Cookie is applied, preserving saved progress', async () => {
    const browserLocks = locks();
    let releaseFirst!: () => void;
    const firstResponse = new Promise<void>(resolve => { releaseFirst = resolve; });
    let cookie: string | null = null;
    let issuedCount = 0;
    const request = vi.fn(async () => {
      const observed = cookie;
      if (observed === null) {
        issuedCount += 1;
        await firstResponse; // An intentionally delayed first HTTP response.
        cookie = 'signed-browser-credential-1';
        return ok(opening(1));
      }
      return ok({ ...opening(1), progressionToken: 'saved-progress',
        hintBundle: bundle(1, [hint]),
        attemptProgress: { strikeCount: 1, completedAtBats: [] } });
    });
    const tabA = createCustomLineupV2BrowserTransport(request, browserLocks);
    const tabB = createCustomLineupV2BrowserTransport(request, browserLocks);
    const pendingA = tabA.bootstrap(ID);
    const pendingB = tabB.bootstrap(ID);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    releaseFirst();
    const [a, b] = await Promise.all([pendingA, pendingB]);
    expect(a).toEqual(opening(1));
    expect(b).toMatchObject({progressionToken: 'saved-progress',
      attemptProgress: { strikeCount: 1 }});
    expect(request).toHaveBeenCalledTimes(2);
    expect(issuedCount).toBe(1);
    expect(browserLocks.request).toHaveBeenCalledWith(
      'initial-baseball:custom-lineup-v2:bootstrap:' + ID,
      {mode:'exclusive'}, expect.any(Function),
    );
  });


  it.each(['headers','body'] as const)('aborts stalled %s before releasing the bootstrap lock', async phase => {
    vi.useFakeTimers();
    try {
      const browserLocks = locks();
      let firstSignal: AbortSignal | undefined;
      const request = vi.fn(async (_url:string, init:RequestInit) => {
        if (firstSignal) {
          expect(firstSignal.aborted).toBe(true);
          return ok(opening(1));
        }
        firstSignal = init.signal!;
        return stalledCustomResponse(firstSignal, phase);
      });
      const a = createCustomLineupV2BrowserTransport(request,browserLocks);
      const b = createCustomLineupV2BrowserTransport(request,browserLocks);
      const both = Promise.allSettled([a.bootstrap(ID),b.bootstrap(ID)]);
      await vi.advanceTimersByTimeAsync(0);
      expect(request).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(14_999);
      expect(request).toHaveBeenCalledTimes(1);
      expect(firstSignal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const [first,second] = await both;
      expect(first).toMatchObject({status:'rejected',reason:{kind:'unavailable'}});
      expect(second).toMatchObject({status:'fulfilled',value:opening(1)});
      expect(request).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('fails closed without cross-tab coordination, rather than silently racing', async () => {
    const network = vi.fn(async () => ok(opening(1)));
    const client = createCustomLineupV2BrowserTransport(network, null);
    await expect(client.bootstrap(ID)).rejects.toMatchObject({kind:'unsupported_browser'});
    expect(network).not.toHaveBeenCalled();
  });

  it('releases the cross-tab lock after a malformed response so a retry can recover', async () => {
    const browserLocks = locks();
    const request = vi.fn()
      .mockResolvedValueOnce(ok({...opening(1), hintBundle:{...bundle(1), checkpoints:['unsafe']}}))
      .mockResolvedValueOnce(ok(opening(1)));
    const a = createCustomLineupV2BrowserTransport(request, browserLocks);
    const b = createCustomLineupV2BrowserTransport(request, browserLocks);
    const results = await Promise.allSettled([a.bootstrap(ID), b.bootstrap(ID)]);
    expect(results[0]).toMatchObject({status:'rejected',reason:{kind:'invalid_response'}});
    expect(results[1]).toMatchObject({status:'fulfilled',value:opening(1)});
    expect(request).toHaveBeenCalledTimes(2);
  });
});

it('uses the authoritative private completion decision without treating it as a failed save',async()=>{
  const s=setup([ok({status:'created',populationAdmitted:false}),ok({status:'existing',populationAdmitted:false}),
    ok({status:'created',populationAdmitted:true}),ok({status:'created',populationAdmitted:'false'})]);
  expect(await s.client.submit(ID)).toBe('private');
  expect(await s.client.submit(ID)).toBe('private');
  expect(await s.client.submit(ID)).toBe('created');
  await expect(s.client.submit(ID)).rejects.toMatchObject({kind:'invalid_response'});
});

it('carries the frozen expected-account fence on bootstrap and submit without using it as an owner selector',async()=>{
  const owner='123e4567-e89b-42d3-a456-426614174099';
  for(const expected of [owner,null]){
    const fetcher=vi.fn(async (_url:string,_init:RequestInit)=>ok(opening(1)));
    const client=createCustomLineupV2BrowserTransport(fetcher,immediateLocks,false,expected);
    await client.bootstrap(ID);
    expect(fetcher.mock.calls[0]?.[1].headers).toEqual({'x-expected-account-id':expected??'guest'});
    fetcher.mockResolvedValueOnce(ok({status:'created'}));
    await client.submit(ID);
    expect(fetcher.mock.calls[1]?.[1].headers).toEqual({'x-expected-account-id':expected??'guest'});
    expect(fetcher.mock.calls[1]?.[1].body).toBeUndefined();
  }
});

/** Model native fetch/body rejection when the supplied signal aborts. */
function stalledCustomResponse(signal: AbortSignal, phase: 'headers' | 'body'): Promise<Response> {
  const stall = () => new Promise<never>((_resolve,reject) => {
    const abort = () => reject(new DOMException('Aborted','AbortError'));
    if (signal.aborted) abort();
    else signal.addEventListener('abort',abort,{once:true});
  });
  if (phase === 'headers') return stall();
  const response = ok({});
  vi.spyOn(response,'json').mockImplementation(stall);
  return Promise.resolve(response);
}

it.each(['headers','body'] as const)('bounds a stalled Custom submit %s and allows exact recovery',async phase=>{
  vi.useFakeTimers();
  try {
    let firstSignal: AbortSignal | undefined;
    const request=vi.fn(async (_url:string,init:RequestInit)=>{
      if (!firstSignal) {
        firstSignal=init.signal!;
        return stalledCustomResponse(firstSignal,phase);
      }
      return ok({status:'existing',populationAdmitted:false});
    });
    const client=createCustomLineupV2BrowserTransport(request,immediateLocks,false,null);
    const first=expect(client.submit(ID)).rejects.toMatchObject({kind:'unavailable'});
    await vi.advanceTimersByTimeAsync(15_000);
    await first;
    expect(firstSignal?.aborted).toBe(true);
    await expect(client.submit(ID)).resolves.toBe('private');
    expect(request.mock.calls.map(([url,init])=>({url,body:init.body,headers:init.headers}))).toEqual(
      Array(2).fill({url:URL+'submit',body:undefined,headers:{'x-expected-account-id':'guest'}}));
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});
