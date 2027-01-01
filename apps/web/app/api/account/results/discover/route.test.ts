import { createPrimaryDailyProofCodec } from '../../../../primaryDailyAttemptProof';
import { createDailyProgressionTokenCodec } from '../../../../dailyProgressionToken';
import { createCustomLineupV2ProgressionTokens } from '../../../../serverCustomLineupV2Bootstrap';
import { CUSTOM_NINE_SESSION_DATE } from '../../../../serverCustomNineBootstrap';
import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { user, finish } = vi.hoisted(() => ({ user: vi.fn(), finish: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@supabase/ssr', () => ({
  createServerClient: (_url: string, _key: string, options: {cookies:{setAll: typeof finish}}) => {
    finish.mockImplementation(() => options.cookies.setAll([{ name:'test-refresh', value:'renewed' }]));
    return { auth: { getUser: user } };
  },
}));
import { GET } from './route';
import { DISCOVER_RESULT_LIMIT, validCompletions } from '../../../../discoverCompletions';

const site = 'https://game.example';
const url = site + '/api/account/results/discover';
const id = '123e4567-e89b-42d3-a456-426614174099';
const puzzleId = 'daily-2026-12-28-editorial-0123abcd';
const custom = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174077';
const cookie = 'sb-qa-auth-token=synthetic';
const get = (headers = {}, path = url) => GET(new NextRequest(path, { headers:{cookie, ...headers} }));
const read = vi.fn();
const primary = { puzzle_id:puzzleId, puzzle_date:'2026-12-28', number:246 };
const linked = { result:{ challenge_id:custom, issued:{ schema_version:2 } } };
const reply = (rows: unknown[], total = rows.length) => Response.json(rows, {
  headers:{ 'content-range': '0-' + (rows.length - 1) + '/' + total },
});
beforeEach(() => {
  for (const flag of ['ACCOUNT_GAME_RESULTS_ENABLED','CREATOR_AUTH_ENABLED','CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED'])
    vi.stubEnv(flag, 'true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL', site);
  vi.stubEnv('SUPABASE_URL','https://qa.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','synthetic');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','synthetic');
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM','2026-12-23');
  user.mockImplementation(async () => {
    finish();
    return {data:{user:{id, email_confirmed_at:'2026-12-22T00:00:00Z'}}};
  });
  vi.stubGlobal('fetch', read.mockImplementation(async (input: string) =>
    reply(input.toString().includes('primary_daily_') ? [primary] : [linked])));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });

it('accepts no selectors and rejects disabled, cross-origin or invalid cookie reads before auth', async () => {
  expect((await get({},url+'?accountId='+id)).status).toBe(404);
  expect((await get({},url.replace(site,'https://other.example'))).status).toBe(404);
  expect((await get({origin:'https://other.example'})).status).toBe(403);
  expect((await get({'sec-fetch-site':'cross-site'})).status).toBe(403);
  expect((await get({cookie:cookie+'; '+cookie})).status).toBe(503);
  expect((await get({cookie:''})).status).toBe(401);
  vi.stubEnv('ACCOUNT_GAME_RESULTS_ENABLED','false');
  expect((await get()).status).toBe(404);
  expect(user).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it('keeps an unavailable session distinct from a guest and never reads their results', async () => {
  user.mockResolvedValueOnce({data:{user:null}}).mockRejectedValueOnce(new Error('sensitive'));
  const guest = await get();
  expect(guest.status).toBe(401);
  expect(await guest.json()).toEqual({error:'authentication_required'});
  const unavailable = await get();
  expect(unavailable.status).toBe(503);
  expect(await unavailable.text()).not.toContain('sensitive');
  expect(read).not.toHaveBeenCalled();
});

it('runs the actual query builder for the verified owner, selecting only account completion metadata', async () => {
  const response = await get({'x-expected-account-id':'not-an-owner'});
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.cookies.has('test-refresh')).toBe(true);
  expect(await response.json()).toEqual({ accountId:id,
    daily:[{puzzleId, puzzleDate:primary.puzzle_date, puzzleNumber:246}], custom:[custom] });
  expect(read).toHaveBeenCalledTimes(2);
  for (const [input] of read.mock.calls) {
    const request = new URL(input);
    const query = Object.fromEntries(request.searchParams);
    expect(query.account_id).toBe('eq.' + id);
    expect(query.limit).toBe(String(DISCOVER_RESULT_LIMIT));
    if (request.pathname.endsWith('primary_daily_signed_completions')) {
      expect(query).toMatchObject({account_bound:'eq.true',ruleset_version:'eq.points-v4',
        puzzle_date:'gte.2026-12-23',select:'puzzle_id,puzzle_date,number:result_row->puzzle_number'});
      expect(query.eligible).toBeUndefined();
    } else {
      expect(request.pathname).toMatch(/custom_result_account_links$/);
      expect(query).toMatchObject({'result.schema_version':'eq.2','result.ruleset_version':'eq.points-v4',
        'result.issued.schema_version':'eq.2','result.issued.ruleset_version':'eq.points-v4'});
      expect(query.select).toBe('result:custom_nine_completed_results!inner(challenge_id,issued:custom_nine_issued_challenges!inner(schema_version))');
    }
  }
});

it('disables each source independently', async () => {
  vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','false');
  expect((await (await get()).json()).custom).toEqual([]);
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM','');
  vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','true');
  expect((await (await get()).json()).daily).toEqual([]);
  expect(read).toHaveBeenCalledTimes(2);
});

it('fails closed for truncation, mismatched identities, malformed joins or failed reads and finishes Auth', async () => {
  for (const bad of [{result:null},{result:{challenge_id:custom,issued:null}}]) {
    read.mockResolvedValueOnce(reply([primary])).mockResolvedValueOnce(reply([bad]));
    expect((await get()).status).toBe(503);
  }
  for (const bad of [reply([primary],501),reply(Array(DISCOVER_RESULT_LIMIT+1).fill(primary)),reply([{...primary,puzzle_date:'2026-12-27'}]),
    reply([{...primary,number:'246'}]),new NextResponse('sensitive',{status:403})]) {
    read.mockResolvedValueOnce(bad);
    const response = await get();
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.cookies.has('test-refresh')).toBe(true);
    expect(await response.json()).toEqual({error:'results_unavailable'});
  }
});

const secret = 'test-verified-activity-private-key-1234';
const other = '123e4567-e89b-42d3-a456-426614174088';
const inner = createDailyProgressionTokenCodec(secret,9);
const proofs = createPrimaryDailyProofCodec(secret);
const customTokens = createCustomLineupV2ProgressionTokens(secret);
const start = '2026-12-29T02:00:00.000Z';
const base = { version:1, rulesetVersion:'points-v4', pitchNumber:1, revealCount:0, strikeCount:1,
  outCount:0, completed:false, puzzleId, puzzleDate:primary.puzzle_date } as const;

function dailyRow(account = id, started = start) {
  const proof = proofs.mint({ puzzleId, puzzleDate:primary.puzzle_date, purpose:'ranked', checkpointed:true,
    verifiedAccountId:account, startedAt: Date.parse(started), progressionToken:inner.sign(base), browserDigest:'a'.repeat(64) });
  return {account_id:account, puzzle_id:puzzleId, puzzle_date:primary.puzzle_date, purpose:'ranked', ruleset_version:'points-v4',
    attempt_id:proof.attemptId, started_at:started, revision:1, progression_token:proofs.sign(proof)};
}
const issued = { puzzle_id:custom, schema_version:2, ruleset_version:'points-v4', creator_account_id:other,
  display_title:'Friends only', strike_limit:3, ...Object.fromEntries(Array.from({length:10},(_,i)=>['slot'+i,i<3?i+1:null])) };
const customClaims = {...base,puzzleId:custom,puzzleDate:CUSTOM_NINE_SESSION_DATE,pitchNumber:2,strikeCount:0} as const;
const attempt = { challenge_id:custom, result_account_id:id, canonical_account_attempt:true, creator_seen:false, status:'active',
  result_account_bound:true, result_account_verified_revision:1, revision:1, issued,
  current_progression_token:customTokens.sign(customClaims) };
const savedCustom = { id:custom, date:null, state:'active', title:'Friends only', at:2, total:3 };
function enableProgress() {
  vi.useFakeTimers({toFake:['Date']});
  vi.setSystemTime(new Date('2026-12-30T04:00:00Z'));
  vi.stubEnv('DAILY_PROGRESSION_SECRET',secret);
  for(const flag of ['PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','CUSTOM_CANONICAL_ACCOUNT_ATTEMPTS_ENABLED',
    'CUSTOM_RESULT_ACCOUNT_LINKS_ENABLED']) vi.stubEnv(flag,'true');
}
function routes(checkpoints:unknown[], attempts:unknown[], completed=false, fault?:Response) {
  read.mockImplementation(async (input:string) => {
    const url = new URL(input);
    switch(url.pathname.split('/').at(-1)) {
      case 'primary_daily_signed_completions': return reply(completed ? [primary] : []);
      case 'custom_result_account_links': return reply(completed ? [linked] : []);
      case 'primary_daily_account_checkpoints': return reply(checkpoints);
      case 'custom_nine_attempt_states': return fault ?? reply(attempts);
      default: throw new Error('Unexpected request');
    }
  });
}

it('projects only current navigation fields from a signed strike and a verified canonical attempt',async()=>{
  enableProgress();
  const daily = dailyRow();
  routes([daily],[attempt]);
  const response = await get({'x-expected-account-id':other});
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  const body = await response.json();
  expect(body).toEqual({accountId:id,daily:[],custom:[],active:[
    {id:puzzleId,date:primary.puzzle_date,title:expect.stringMatching(/^Daily Nine #\d+$/),state:'active',at:1,total:9},
    savedCustom,
  ]});
  expect(validCompletions(body)).toBe(true);
  expect(read).toHaveBeenCalledTimes(4);
  const urls = read.mock.calls.map(([input])=>new URL(input));
  const query = (table:string)=>Object.fromEntries(urls.find(u=>u.pathname.endsWith(table))!.searchParams);
  expect(query('primary_daily_account_checkpoints')).toMatchObject({account_id:'eq.'+id,purpose:'eq.ranked',
    ruleset_version:'eq.points-v4',terminal_at_bats:'is.null',terminal_browser_digest:'is.null',
    started_at:'gte.2026-11-30T04:00:00.000Z',limit:'500'});
  const scoped = query('custom_nine_attempt_states');
  expect(scoped).toMatchObject({result_account_id:'eq.'+id,canonical_account_attempt:'eq.true',creator_seen:'eq.false',
    result_account_bound:'eq.true',revision:'gt.0',status:'eq.active',limit:'500'});
  expect(scoped.select).toContain('issued:custom_nine_issued_challenges(');
  expect(scoped.select).toContain('slot9:clue_snapshot->pitches->9->pitchNumber');
  expect(scoped.select).not.toMatch(/canonical_player|hintValues|browser_key|terminal_at_bats|clue_snapshot[,)]/);
});

it('prefers both completed receipts over overlapping active snapshots and keeps admissions pause readable',async()=>{
  enableProgress();
  vi.stubEnv('ACCOUNT_ACTIVE_GAME_ADMISSIONS_PAUSED','true');
  routes([dailyRow()],[attempt],true);
  expect(await (await get()).json()).toMatchObject({active:[],custom:[custom],daily:[{puzzleId}]});
  vi.stubEnv('PRIMARY_DAILY_ACCOUNT_CHECKPOINTS_ENABLED','false');
  routes([],[attempt]);
  expect((await (await get()).json()).active).toEqual([savedCustom]);
  vi.stubEnv('CUSTOM_CANONICAL_ACCOUNT_ATTEMPTS_ENABLED','false');
  expect(await (await get()).json()).toEqual({accountId:id,custom:[],daily:[]});
  expect(read).toHaveBeenCalledTimes(4+3+2);
});

it('counts confirmed actions only, including the final strike, on a past Daily with local hints',async()=>{
  enableProgress();
  vi.stubEnv('CUSTOM_CANONICAL_ACCOUNT_ATTEMPTS_ENABLED','false');
  const row = dailyRow(), proof = proofs.verify(row.progression_token);
  const signed = proofs.sign({...proof, progressionToken:inner.sign({...base,pitchNumber:2,outCount:1,strikeCount:0}),
    atBats:[{pitchNumber:1,initials:'AB',hintsRevealed:2,outcome:'K',wrongGuesses:3,resolution:'strikeout'}]});
  routes([{...row,progression_token:signed,revision:3}],[]);
  expect((await (await get()).json()).active).toMatchObject([{id:puzzleId,at:2,total:9}]);
  routes([{...row,progression_token:signed,revision:5}],[]);
  expect((await (await get()).json()).active).toBeNull();
  vi.setSystemTime(new Date('2027-01-29T04:00:00Z'));
  routes([row],[]);
  expect((await (await get()).json()).active).toBeNull();
  routes([],[]);
  expect((await (await get()).json()).active).toEqual([]);
});

it('withholds partial history on stale ownership, an invalid proof or mismatched challenge without hiding finishes',async()=>{
  enableProgress();
  const valid = dailyRow();
  const foreign = dailyRow(other);
  const rejected = async()=>{
    const response=await get();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({accountId:id,daily:[{puzzleId,puzzleDate:primary.puzzle_date,puzzleNumber:246}],
      custom:[custom],active:null});
  };
  for(const row of [foreign,{...foreign,account_id:id},{...valid,purpose:'practice'},{...valid,attempt_id:other},
    {...valid,revision:0},{...valid,progression_token:valid.progression_token+'x'},
    {...valid,puzzle_date:'2026-12-27'}, {...valid,started_at:'2026-11-28T00:00:00Z'}]){
    routes([row],[attempt],true);
    await rejected();
  }
  for(const patch of [{issued:null},{issued:{...issued,puzzle_id:other}},{issued:{...issued,slot1:null}},
    {issued:{...issued,creator_account_id:id}},{result_account_id:other},{canonical_account_attempt:false},
    {result_account_verified_revision:0},{result_account_bound:false},{creator_seen:true},{status:'completed'},
    {revision:0,result_account_verified_revision:0},{revision:8,result_account_verified_revision:8},
    {current_progression_token:customTokens.sign({...customClaims,outCount:2})},
    {current_progression_token:attempt.current_progression_token+'x'},
    {current_progression_token:customTokens.sign({...customClaims,pitchNumber:1})},
    {current_progression_token:customTokens.sign({...customClaims,pitchNumber:4})}]){
    routes([valid],[{...attempt,...patch}],true);
    await rejected();
  }
  routes([],[attempt,attempt],true);
  await rejected();
  for(const fault of [reply([attempt],2),new Response('private error',{status:403})]){
    routes([valid],[],true,fault);
    await rejected();
  }
});

it('accepts a first Custom strike with a local hint committed alongside it, including a ten-player issuance',async()=>{
  enableProgress();
  const current = customTokens.sign({...customClaims,pitchNumber:1,revealCount:1,strikeCount:1});
  const allSlots = Object.fromEntries(Array.from({length:10},(_,i)=>['slot'+i,i+1]));
  routes([],[{...attempt,issued:{...issued,...allSlots},revision:2,result_account_verified_revision:2,
    current_progression_token:current}]);
  expect((await (await get()).json()).active).toEqual([{...savedCustom,at:1,total:10}]);
  routes([],[{...attempt,current_progression_token:current}]);
  expect((await (await get()).json()).active).toBeNull();
});

it('rejects invalid navigation metadata and extra fields on the client',()=>{
  const valid = (active:unknown)=>validCompletions({accountId:id,daily:[],custom:[],active});
  for(const input of [false,{},[savedCustom,savedCustom],[{...savedCustom,at:4}],[{...savedCustom,at:0}],
    [{...savedCustom,date:primary.puzzle_date}],[{...savedCustom,token:'hidden'}],[{...savedCustom,state:'complete'}]]) {
    expect(valid(input)).toBe(false);
  }
  for(const input of [undefined,null,[],[savedCustom]])expect(valid(input)).toBe(true);
});

it('verifies a bounded public noncreator set and excludes all account attempts only on demand', async () => {
  enableProgress();
  for (const flag of ['COMMUNITY_LINEUPS_ENABLED','CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED','ACCOUNT_PROFILE_ENABLED'])
    vi.stubEnv(flag,'true');
  const started = 'daily-2027-01-01-editorial-deadbeef';
  const tried = 'custom-lineup-v2-' + other;
  const own = 'custom-lineup-v2-' + id;
  let partial = '';
  const queries = new Map<string,Record<string,string>>();
  read.mockImplementation(async (input: string) => {
    const u = new URL(input);
    const table = u.pathname.split('/').at(-1)!;
    const q = Object.fromEntries(u.searchParams);
    if (!q.select?.startsWith('id:')) return reply([]);
    queries.set(table,q);
    const ids: Record<string,string[]> = {
      primary_daily_account_checkpoints:[started],
      community_current:[custom,own,tried],
      custom_nine_issued_challenges:[custom,tried],
      custom_nine_attempt_states:[tried],
    };
    const list = ids[table]!.map(value => ({id:value}));
    return reply(list, list.length + Number(table === partial));
  });
  expect((await (await get()).json()).unplayed).toBeUndefined();
  expect(queries.size).toBe(0);
  const request = () => get({'x-ib-discover-unplayed':'1','x-expected-account-id':other});
  const response = await request();
  const body = await response.json();
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(body.unplayed).toEqual({startedDaily:[started],availableCustom:[custom],saveScope:expect.stringMatching(/^[a-f0-9]{64}$/)});
  expect(body.accountId).toBe(id);
  expect(queries.get('primary_daily_account_checkpoints')).toMatchObject({account_id:'eq.'+id,puzzle_date:'gte.2027-01-01'});
  expect(queries.get('community_current')).toMatchObject({state:'eq.public',limit:'50'});
  expect(queries.get('custom_nine_issued_challenges')).toMatchObject({creator_account_id:'neq.'+id,
    schema_version:'eq.2',ruleset_version:'eq.points-v4'});
  const attempts = queries.get('custom_nine_attempt_states')!;
  expect(attempts).toMatchObject({result_account_id:'eq.'+id,select:'id:challenge_id'});
  expect(attempts.challenge_id).toContain(tried);
  expect(attempts.status).toBeUndefined();
  expect(attempts.canonical_account_attempt).toBeUndefined();
  for (const table of queries.keys()) {
    partial = table;
    const evidence = (await (await request()).json()).unplayed;
    expect(table.startsWith('primary') ? evidence.startedDaily : evidence.availableCustom).toBeNull();
  }
  vi.stubEnv('ACCOUNT_ACTIVE_GAME_ADMISSIONS_PAUSED','true');
  expect((await (await request()).json()).unplayed).toMatchObject({startedDaily:null,availableCustom:null});
});
