import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCustomLineupIssuedClueSnapshot } from '@initial-baseball/daily';
import { handleCustomLineupV2GameplayPost } from './serverCustomLineupV2GameplayHttp';
import { createCustomLineupV2ProgressionTokens } from './serverCustomLineupV2Bootstrap';
import { CUSTOM_NINE_SESSION_DATE } from './serverCustomNineBootstrap';

vi.mock('server-only', () => ({}));
const from = vi.hoisted(() => vi.fn());
vi.mock('./serverSupabaseClient', () => ({ createServerSupabaseClient: () => ({ from }) }));
vi.mock('./serverCustomLineupV2AccountCreatorExclusion', () => ({
  inspectCustomLineupV2AccountCreator: async () => ({ owner: false, accountId: account, finish: (r:Response) => r }),
}));
vi.mock('./canonicalDailyPlayerLookup', () => ({
  getCanonicalDailyPlayer: (id: string) => ({ id, fullName: 'SECRET_ANSWER', displayName: 'SECRET_ANSWER',
    primaryRole: 'hitter', primaryPosition: 'RF' }),
}));

vi.mock('./serverCanonicalData', () => ({
  getCanonicalRevealReader: () => ({
    getReveal: (playerId:string) => ({playerId,displayName:'SECRET_ANSWER',playerType:'hitter',
      career:{primaryPosition:'RF',firstSeason:2001,lastSeason:2002,teamIds:[],batting:null,pitching:null,advanced:null},
      seasons:[]}),
  }),
}));

const account = '123e4567-e89b-42d3-a456-426614174099';
const other = '123e4567-e89b-42d3-a456-426614174098';
const puzzleId = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const secret = 'test-custom-resolution-progression-only';
const origin = 'https://test.example';
const ids = ['ibp_' + '1'.repeat(20), 'ibp_' + '2'.repeat(20)];
const tokens = createCustomLineupV2ProgressionTokens(secret);
const initial = tokens.sign({version:1, rulesetVersion:'points-v4', puzzleId, puzzleDate:CUSTOM_NINE_SESSION_DATE,
  pitchNumber:1, revealCount:0, strikeCount:0, outCount:0, completed:false});
const issued = { puzzle_id:puzzleId, schema_version:2, ruleset_version:'points-v4', canonical_player_ids:ids,
  strike_limit:3, issued_at:'2026-10-14T19:00:00Z', clue_snapshot:createCustomLineupIssuedClueSnapshot({
    hintLayout:[
      {slot:1,hintType:'main_decade',displayLabel:'Decade'},
      {slot:2,hintType:'teams',displayLabel:'Teams'},
      {slot:3,hintType:'position',displayLabel:'Position'},
      {slot:4,hintType:'stats',displayLabel:'Stats'}],
    pitches:ids.map((canonicalPlayerId,i)=>({pitchNumber:i+1,canonicalPlayerId,initials:'P'+(i+1),
      hintValues:['2000s','Mets','RF','PRIVATE_HINT']})),
  }) };
const row = {challenge_id:puzzleId, browser_key_digest:'a'.repeat(64),
  attempt_id:'123e4567-e89b-42d3-a456-426614174010', revision:0, creator_seen:false, terminal_at_bats:[],
  current_progression_token:initial, status:'active', completed_at:null, created_at:issued.issued_at, updated_at:issued.issued_at,
  canonical_account_attempt:true, result_account_id:account, result_account_bound:true, result_account_verified_revision:0, issued};

function send(owner = account, body:unknown = {progressionToken:initial, submittedPlayerId:ids[1]}) {
  return handleCustomLineupV2GameplayPost(new Request(origin+'/api/custom-lineup/challenges/'+puzzleId+'/attempt/resolve', {
    method:'POST', headers:{origin,'content-type':'application/json','x-expected-account-id':owner},
    body:JSON.stringify(body),
  }), {params:Promise.resolve({puzzleId})}, 'resolve');
}

// Simulate read and conditional write separately. Verify the actual projection,
// server decoders, signed resolution, guarded update and public serialization.
function database(data:unknown = row, lose=false, error:unknown=null) {
  const read = {select:vi.fn().mockReturnThis(), eq:vi.fn().mockReturnThis(),
    maybeSingle:vi.fn(async () => ({ data, error }))};
  const write = {select:vi.fn().mockReturnThis(), eq:vi.fn().mockReturnThis(), maybeSingle:vi.fn()};
  const update = vi.fn((patch:object) => {
    write.maybeSingle.mockResolvedValue({data:lose ? null : {...row, ...patch},error:null});
    return write;
  });
  from.mockReturnValue({...read,update});
  return { read, write, update };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('DAILY_PROGRESSION_SECRET',secret);
  for (const name of ['ACCOUNT_GAME_RESULTS_ENABLED','CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED',
    'CUSTOM_RESULT_ACCOUNT_LINKS_ENABLED','CUSTOM_CANONICAL_ACCOUNT_ATTEMPTS_ENABLED']) vi.stubEnv(name,'true');
});
afterEach(() => {vi.unstubAllEnvs();vi.restoreAllMocks();});

describe('canonical Custom resolve',()=>{
  it('reads one verified attempt with its frozen challenge and commits exactly once',async()=>{
    const {read,write,update}=database();
    const result=await send();
    expect(result.status).toBe(200);
    const body=await result.json();
    expect(body).toMatchObject({kind:'incorrect',revision:1,strikeCount:1});
    expect(Object.keys(body).sort()).toEqual(['kind','progressionToken','revision','strikeCount']);
    expect(result.headers.get('cache-control')).toBe('private, no-store');
    expect(result.headers.get('set-cookie')).toBeNull();
    expect(from.mock.calls).toEqual([['custom_nine_attempt_states'],['custom_nine_attempt_states']]);
    expect(read.select).toHaveBeenCalledOnce();
    expect(read.select.mock.calls[0]![0]).toContain('issued:custom_nine_issued_challenges(');
    expect(read.eq.mock.calls).toEqual([['challenge_id',puzzleId],['result_account_id',account],['canonical_account_attempt',true]]);
    expect(write.eq.mock.calls).toEqual(expect.arrayContaining([['challenge_id',puzzleId],['attempt_id',row.attempt_id],
      ['browser_key_digest',row.browser_key_digest],['result_account_id',account],['revision',0],
      ['current_progression_token',initial],['status','active'],['creator_seen',false],['result_account_bound',true]]));
    expect(update).toHaveBeenCalledOnce();
    expect(update).toHaveBeenCalledWith(expect.objectContaining({result_account_verified_revision:1,revision:1}));
  });
  it('returns no successor or reveal when another device wins',async()=>{
    const {update}=database(row,true);
    const result=await send();
    expect(result.status).toBe(409);
    expect(await result.json()).toEqual({error:'conflict'});
    expect(update).toHaveBeenCalledOnce();
  });
  it('withholds a terminal answer after a lost write, including locally revealed hints',async()=>{
    const {update,write}=database(row,true);
    const hinted = tokens.sign({...tokens.verify(initial),revealCount:2});
    const result=await send(account,{progressionToken:hinted,giveUp:true});
    expect(result.status).toBe(409);
    expect(await result.json()).toEqual({error:'conflict'});
    expect(update).toHaveBeenCalledOnce();
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      revision:3,result_account_verified_revision:3,
      terminal_at_bats:[expect.objectContaining({hintsRevealed:2,resolution:'give_up'})],
    }));
    expect(write.eq).toHaveBeenCalledWith('current_progression_token',initial);
    expect(write.eq).toHaveBeenCalledWith('revision',0);
  });
  it('never lets a stale display select the owner',async()=>{
    database();
    expect((await send(other)).status).toBe(409);
    expect(from).not.toHaveBeenCalled();
  });
  it('does not change to legacy credentials on a missing join, invalid provenance or read failure',async()=>{
    vi.spyOn(console,'error').mockImplementation(()=>{});
    for(const bad of [{issued:null},{issued:{...issued,puzzle_id:puzzleId.slice(0,-1)+'1'}},
      {challenge_id:puzzleId.slice(0,-1)+'1'},{canonical_account_attempt:false},{result_account_id:other},
      {result_account_verified_revision:1},{result_account_bound:false},{creator_seen:true},{terminal_at_bats:[{}]}]){
      const {update}=database({...row,...bad});
      const result=await send();
      expect(result.status).toBe(503);
      expect(await result.json()).toEqual({error:'session_unavailable'});
      expect(update).not.toHaveBeenCalled();
    }
    database(null,false,{message:'PRIVATE_HINT'});
    expect((await send()).status).toBe(503);
    database(null);
    expect((await send()).status).toBe(403);
  });
  it('will not advance tampered or stale signed state or accept client-supplied rows',async()=>{
    const {update}=database();
    for (const body of [{progressionToken:initial+'x',giveUp:true},{progressionToken:initial,giveUp:true,issued}]) {
      expect((await send(account,body)).status).toBe(400);
    }
    expect(update).not.toHaveBeenCalled();
    const ahead=tokens.sign({...tokens.verify(initial),strikeCount:1});
    const stale=database({...row,revision:1,result_account_verified_revision:1,current_progression_token:ahead});
    expect((await send()).status).toBe(409);
    expect(stale.update).not.toHaveBeenCalled();
  });
});
