import { getDailyPuzzleNumber } from '@initial-baseball/daily';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as primary from './serverAuthoritativeOriginalPrimary';
import { readRankedLineups } from './serverDiscoverHighlights';

vi.mock('server-only', () => ({}));
const db = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./serverSupabaseClient', () => ({ createServerSupabaseClient: () => db }));
const today = '2027-01-04';
const yesterday = '2027-01-03';
const number = getDailyPuzzleNumber(today);
const main = (date: string) => ({ primary: true, puzzle_id:'daily-' + date + '-editorial-12345678',
  puzzle_date:date, puzzle_number:getDailyPuzzleNumber(date), ruleset_version:'points-v4' });
const frozen = { puzzleId:main(today).puzzle_id, puzzleDate:today, puzzleNumber:number };
const named = (n: number) => ({ puzzle_id:'daily-ed-v1-907f33db-c38f-43c3-8e6b-' + String(n).padStart(12, '0'),
  puzzle_date:today, puzzle_number:number, title:'All Eras', edition_key:'edition-' + n,
  edition_number:n, schema_version:1, ruleset_version:'points-v4', competition_mode:'ranked' });
const custom = { puzzleId:'custom-lineup-v2-629e3661-2b75-4fba-9c67-d068565efae4', title:'Mets lefties',
  creator:'Yaakov', creatorKey:'de0c2065-005c-4daf-9c7b-51932937e87d', atBats:8, publishedAt:'2027-01-04T07:59:59.999999+00:00' };
const read = () => readRankedLineups(new AbortController().signal);
const respond = (data: unknown) => db.rpc.mockReturnValueOnce({ abortSignal: async () => ({ data }) });
const recent = (...items: unknown[]) => ({ kind:'recent', items });
const hot = (...items: object[]) => ({ kind:'hot', items:items.map((row,i) => ({ rank:i+1, plays:items.length-i, ...row })) });
const reject = async (data: unknown) => { respond(data); await expect(read()).rejects.toThrow(); };

beforeEach(() => {
  vi.useFakeTimers().setSystemTime(new Date(today + 'T16:00Z'));
  for (const flag of ['OFFICIAL_DAILY_EDITION_ARCHIVE_ENABLED', 'OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED',
    'OFFICIAL_DAILY_EDITION_HTTP_ENABLED', 'OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED',
    'OFFICIAL_DAILY_EDITION_CHOICE_ENABLED', 'OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED',
    'OFFICIAL_DAILY_EDITION_COMPETITIVE_HTTP_ENABLED', 'OFFICIAL_DAILY_COMPETITIVE_UI_QA',
    'ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED', 'ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED']) vi.stubEnv(flag,'true');
  vi.stubEnv('VERCEL_ENV','preview');
  vi.stubEnv('ORIGINAL_PRIMARY_RELEASE_MODE','prepared');
  vi.stubEnv('ORIGINAL_PRIMARY_REQUIRED_FROM','2026-12-27');
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM','2027-01-01');
  vi.spyOn(primary, 'readCurrentFrozenPrimaryIdentity').mockResolvedValue(frozen);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); db.rpc.mockReset(); });

it('keeps exact primary, same-day named editions and public Community targets distinct on one deadline', async () => {
  const abortSignal = vi.fn().mockResolvedValue({ data:hot(main(today), named(2), named(3), custom, main(yesterday)) });
  db.rpc.mockReturnValueOnce({ abortSignal });
  const result = await read();
  expect(db.rpc).toHaveBeenCalledTimes(1);
  expect(db.rpc).toHaveBeenCalledWith('discover_lineups_v2', {
    p_first_day:'2026-12-06', p_last_day:today, p_ranked_ids:null, p_current_primary_id:frozen.puzzleId,
    p_include_archive:true, p_prepared_from:'2026-12-27', p_signed_from:'2027-01-01',
  });
  expect(primary.readCurrentFrozenPrimaryIdentity).toHaveBeenCalledWith(db, today, abortSignal.mock.calls[0]![0]);
  expect(result).toEqual({ kind:'hot', items:[
    { ...frozen, primary:true, title:'All Eras', href:'/daily/main/'+today, rank:1, plays:5 },
    ...[2,3].map(n => ({ ...frozen, puzzleId:named(n).puzzle_id, primary:false, title:'All Eras',
      href:'/daily/editions/'+named(n).puzzle_id+'?date='+today, rank:n, plays:6-n })),
    { ...custom, rank:4, plays:2 },
    { puzzleId:main(yesterday).puzzle_id, puzzleDate:yesterday, puzzleNumber:number-1, primary:true,
      title:'Daily Nine (All Eras)', href:'/archive/original/'+yesterday+'/'+main(yesterday).puzzle_id, rank:5, plays:1 },
  ] });
});

it('keeps Recent unranked and checks the Pacific release boundary and microseconds, including ties', async () => {
  const earlier = { ...custom, puzzleId:custom.puzzleId.slice(0,-1)+'5', publishedAt:'2027-01-04T07:59:59.999998Z' };
  respond(recent(main(today), custom, earlier, main(yesterday)));
  expect((await read()).items.map(({ plays, rank }) => [plays,rank])).toEqual(Array(4).fill([null,null]));
  respond(recent());
  expect(await read()).toEqual(recent());
  for (const bad of [recent(earlier,custom), recent(custom,main(today)), hot(earlier,{ ...custom, plays:2 }),
    recent(custom, { ...earlier, creator:'Another creator' }),
    recent({ ...custom, rank:1 }), recent({ ...custom, plays:null }), recent({ ...custom, publishedAt:today+'T16:00:00.000001Z' })])
    await reject(bad);
});

it('fails the whole read on overflow, invalid rows, duplicate slots, private fields and bad ranks', async () => {
  const full = Array.from({ length:545 }, (_,i) => named(2+i));
  respond(hot(...full));
  expect((await read()).items).toHaveLength(545);
  for (const bad of [null, {}, { kind:'unknown', items:[] }, recent(null), recent({}), recent(...full, named(547)),
    hot(...full,named(547)), hot(named(2)), hot(custom,custom), hot(named(2),{ ...named(3), edition_key:'edition-2' }),
    hot(named(2),{ ...named(3), edition_number:2 }), hot(named(2),{ ...named(3), puzzle_id:named(2).puzzle_id }),
    hot(custom,{ ...named(2), rank:3 }), hot(custom,{ ...named(2), plays:3 }), hot(custom,{ ...named(2), plays:0 }),
    hot(custom,{ ...named(2), plays:1.5 }), recent({ ...main(today), answers:['secret'] }),
    recent({ ...named(2), clue_snapshot:'private' }), recent({ ...custom, state:'unlisted' }),
    recent({ ...custom, creator:'user@example.test' }), recent({ ...custom, creatorKey:'private' }),
    recent(main('2026-12-05')), recent(main('2027-01-05')), recent({ ...main(today), ruleset_version:'other' }),
    recent({ ...main(today), puzzle_number:number-1 }), recent({ ...main(today), puzzle_id:main(yesterday).puzzle_id }),
    recent({ ...main(today), puzzle_id:frozen.puzzleId.slice(0,-1)+'9' }), recent({ ...named(2), competition_mode:'legacy-practice' })])
    await reject(bad);
});

it('fences current, archive, chooser and per-edition gates independently', async () => {
  vi.stubEnv('ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED','false');
  vi.stubEnv('OFFICIAL_DAILY_EDITION_CHOICE_ENABLED','false');
  vi.stubEnv('OFFICIAL_DAILY_COMPETITIVE_UI_QA','false');
  respond(recent(main(today)));
  expect((await read()).items).toHaveLength(1);
  expect(db.rpc).toHaveBeenCalledWith('discover_lineups_v2', expect.objectContaining({
    p_current_primary_id:frozen.puzzleId, p_include_archive:false, p_last_day:yesterday, p_ranked_ids:[],
  }));
  await reject(recent(main(yesterday)));
  vi.mocked(primary.readCurrentFrozenPrimaryIdentity).mockResolvedValueOnce(null);
  await reject(recent(main(today)));
  vi.stubEnv('OFFICIAL_DAILY_COMPETITIVE_UI_QA','true');
  await reject(recent(named(2)));
  vi.stubEnv('OFFICIAL_DAILY_EDITION_CHOICE_ENABLED','true');
  vi.stubEnv('VERCEL_ENV','production');
  vi.stubEnv('OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED','false');
  vi.stubEnv('OFFICIAL_DAILY_COMPETITIVE_PRODUCTION_ENABLED','true');
  vi.stubEnv('OFFICIAL_DAILY_COMPETITIVE_PRODUCTION_PUZZLE_IDS',named(2).puzzle_id);
  await reject(recent(named(3)));
  await reject(recent({ ...named(2), competition_mode:'unknown' }));
  respond(recent(named(2)));
  expect((await read()).items).toHaveLength(1);
  expect(db.rpc).toHaveBeenCalledWith('discover_lineups_v2', expect.objectContaining({ p_ranked_ids:[named(2).puzzle_id] }));
});

it('never issues a missing primary and stops before the ranking read if the shared deadline expires', async () => {
  vi.mocked(primary.readCurrentFrozenPrimaryIdentity).mockRestore();
  const state = { observed_at:today+'T16:00:00Z', editorial:null, receipt:null,
    required_from:'2026-12-27', prepared_from:'2026-12-27' };
  respond(state);
  respond(recent(custom));
  expect((await read()).items).toHaveLength(1);
  expect(db.rpc).toHaveBeenNthCalledWith(1,'read_authoritative_original_primary',{ p_date:today });
  expect(db.rpc).toHaveBeenNthCalledWith(2,'discover_lineups_v2',expect.objectContaining({ p_current_primary_id:null }));
  const deadline = new AbortController();
  vi.spyOn(AbortSignal,'timeout').mockReturnValueOnce(deadline.signal);
  db.rpc.mockReturnValueOnce({ abortSignal:async () => { deadline.abort(); return { data:state }; } });
  await expect(read()).rejects.toThrow();
  expect(db.rpc.mock.calls.map(([name]) => name)).toEqual(['read_authoritative_original_primary', 'discover_lineups_v2', 'community_directory_v1', 'read_authoritative_original_primary']);
  expect(db.rpc).toHaveBeenLastCalledWith('read_authoritative_original_primary',{ p_date:today });
});

it('rejects invalid current proofs, policy errors, cancellation and reads spanning midnight', async () => {
  for (const identity of [{ ...frozen, puzzleDate:yesterday }, { ...frozen, puzzleNumber:0 }, { ...frozen, puzzleId:'unverified' }]) {
    vi.mocked(primary.readCurrentFrozenPrimaryIdentity).mockResolvedValueOnce(identity);
    await expect(read()).rejects.toThrow();
  }
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM','invalid');
  await expect(read()).rejects.toThrow();
  vi.stubEnv('PRIMARY_DAILY_SIGNED_FROM',undefined);
  expect(db.rpc).not.toHaveBeenCalled();
  const request = new AbortController();
  db.rpc.mockReturnValueOnce({ abortSignal: async () => { request.abort(); return { data:recent() }; } });
  await expect(readRankedLineups(request.signal)).rejects.toThrow();
  db.rpc.mockReturnValueOnce({ abortSignal: async () => ({ error:'private', data:recent() }) });
  await expect(read()).rejects.toThrow();
  db.rpc.mockReturnValueOnce({ abortSignal: async () => {
    vi.setSystemTime(new Date('2027-01-05T08:00Z'));
    return { data:recent() };
  } });
  await expect(read()).rejects.toThrow();
});

it('keeps an admitted Recent list when the counts stall after slow admission',async()=>{
  vi.spyOn(performance,'now').mockImplementation(()=>Date.now());
  const deadline = new AbortController();
  vi.spyOn(AbortSignal,'timeout').mockReturnValueOnce(deadline.signal);
  setTimeout(()=>deadline.abort(),3500);
  db.rpc.mockReturnValueOnce({abortSignal: async()=>{
    await new Promise(resolve=>setTimeout(resolve,2800));
    return {data:recent(custom)};
  }}).mockReturnValueOnce({abortSignal:()=>new Promise(()=>{})});
  const result = read();
  await vi.advanceTimersByTimeAsync(3400);
  expect(db.rpc).toHaveBeenCalledTimes(2);
  expect(await result).toMatchObject({kind:'recent',items:[{puzzleId:custom.puzzleId,plays:null}]});
  expect(deadline.signal.aborted).toBe(false);
});

it('honors caller cancellation during optional reads',async()=>{
  const request = new AbortController();
  respond(recent(custom));
  db.rpc.mockReturnValueOnce({abortSignal: async()=>{request.abort();return {error:true};}});
  await expect(readRankedLineups(request.signal)).rejects.toThrow();
});
