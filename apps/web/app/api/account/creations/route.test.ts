import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
vi.mock('server-only', () => ({}));
vi.mock('../../../serverCommunity', () => ({ isCommunityEnabled: () => process.env.COMMUNITY_LINEUPS_ENABLED === 'true' }));
vi.mock('../../../serverCreatorAccountAuth', () => ({
  creatorAuthConfiguration: vi.fn(() => ({ origin: 'https://example.test' })),
  creatorAuthClient: vi.fn(() => ({ client: {}, finish: (response: unknown) => response })),
  verifiedCreatorAccount: vi.fn(),
  creatorAuthResponse: (response: unknown) => response,
}));
vi.mock('../../../serverSupabaseClient', () => ({ createServerSupabaseClient: vi.fn(() => ({})) }));
vi.mock('../../../serverCreatorCreationsRead', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../serverCreatorCreationsRead')>();
  return { ...actual, listVerifiedCreatorCreations: vi.fn() };
});
import { GET } from './route';
import { creatorAuthConfiguration, verifiedCreatorAccount } from '../../../serverCreatorAccountAuth';
import { listVerifiedCreatorCreations } from '../../../serverCreatorCreationsRead';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';

const UUID = '123e4567-e89b-42d3-a456-426614174099';
const PUZZLE = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const CURSOR = '2026-10-26T20:00:00.123456+00:00|' + PUZZLE;
function request(query = '') {
  return new NextRequest('https://example.test/api/account/creations' + query);
}
beforeEach(() => {
  vi.stubEnv('COMMUNITY_LINEUPS_ENABLED','false');
  vi.mocked(creatorAuthConfiguration).mockReset();
  vi.mocked(creatorAuthConfiguration).mockReturnValue({
    origin: 'https://example.test', supabaseUrl: 'https://qa.supabase.co', key: 'publishable',
  });
  vi.mocked(verifiedCreatorAccount).mockReset();
  vi.mocked(verifiedCreatorAccount).mockResolvedValue({ id: UUID });
  vi.mocked(listVerifiedCreatorCreations).mockReset();
  vi.mocked(listVerifiedCreatorCreations).mockResolvedValue({ creations: [], nextCursor: null });
  vi.mocked(createServerSupabaseClient).mockClear();
});
afterEach(()=>{vi.unstubAllEnvs();});

describe('verified creator My Creations paginated API', () => {
  it('fails closed before DB access on disabled config or unsigned session', async () => {
    vi.mocked(creatorAuthConfiguration).mockReturnValueOnce(null);
    expect((await GET(request())).status).toBe(404);
    vi.mocked(verifiedCreatorAccount).mockResolvedValueOnce(null);
    const result = await GET(request());
    expect(result.status).toBe(401);
    expect(await result.json()).toEqual({ error: 'authentication_required' });
    expect(createServerSupabaseClient).not.toHaveBeenCalled();
  });

  it('uses only the verified session UUID for the first private page', async () => {
    const page = { creations: [{
      puzzleId: PUZZLE, title: 'Mets Legends', issuedAt: '2026-10-26T20:00:00Z',
    }], nextCursor: CURSOR };
    vi.mocked(listVerifiedCreatorCreations).mockResolvedValueOnce(page);
    const result = await GET(request());
    expect(result.status).toBe(200);
    const payload = await result.json();
    expect(payload).toEqual({ ...page, accountScope: createHash('sha256')
      .update('initial-baseball:my-creations:v1:' + UUID).digest('hex') });
    expect(JSON.stringify(payload)).not.toContain(UUID);
    expect(listVerifiedCreatorCreations).toHaveBeenCalledWith(expect.anything(), UUID, null, null);
  });

  it('changes the presentation scope when another verified account pages the list', async () => {
    const a = await (await GET(request())).json() as { accountScope: string };
    const other = '123e4567-e89b-42d3-a456-426614174098';
    vi.mocked(verifiedCreatorAccount).mockResolvedValueOnce({ id: other });
    const b = await (await GET(request('?cursor=' + encodeURIComponent(CURSOR)))).json() as { accountScope: string };
    expect(a.accountScope).toMatch(/^[0-9a-f]{64}$/);
    expect(b.accountScope).not.toBe(a.accountScope);
    expect(listVerifiedCreatorCreations).toHaveBeenLastCalledWith(expect.anything(), other, CURSOR, null);
    expect(JSON.stringify(b)).not.toContain(other);
  });

  it('allows a bounded exact cursor without accepting account filters or duplicates', async () => {
    const response = await GET(request('?cursor=' + encodeURIComponent(CURSOR)));
    expect(response.status).toBe(200);
    expect(listVerifiedCreatorCreations).toHaveBeenCalledWith(expect.anything(), UUID, CURSOR, null);
    vi.mocked(listVerifiedCreatorCreations).mockClear();
    vi.mocked(createServerSupabaseClient).mockClear();
    for (const query of [
      '?accountId=other', '?cursor=', '?cursor=../../secret',
      '?cursor=' + encodeURIComponent(CURSOR) + '&accountId=other',
      '?cursor=' + encodeURIComponent(CURSOR) + '&cursor=' + encodeURIComponent(CURSOR),
    ]) {
      expect((await GET(request(query))).status).toBe(404);
    }
    expect(listVerifiedCreatorCreations).not.toHaveBeenCalled();
    expect(createServerSupabaseClient).not.toHaveBeenCalled();
  });

  it('sanitizes provider errors without leaking SQL, account IDs or clues', async () => {
    vi.mocked(listVerifiedCreatorCreations).mockRejectedValueOnce(new Error('private clue/SQL'));
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'creations_unavailable' });
  });
});

it('searches the account library with a bounded title filter and exact cursor', async () => {
  expect((await GET(request('?q=Mets&cursor=' + encodeURIComponent(CURSOR)))).status).toBe(200);
  expect(listVerifiedCreatorCreations).toHaveBeenCalledWith(expect.anything(), UUID, CURSOR, 'Mets');
  vi.mocked(listVerifiedCreatorCreations).mockClear();
  for (const query of ['?q=', '?q=Mets&q=Yankees', '?q=Mets&accountId=other', '?q=' + 'x'.repeat(121), '?q=*']) {
    expect((await GET(request(query))).status).toBe(404);
  }
  expect(listVerifiedCreatorCreations).not.toHaveBeenCalled();
});

it('checks only this verified page in one read and omits uncertain visibility', async () => {
  const creations = [PUZZLE,PUZZLE.slice(0,-1)+'1'].map(puzzleId=>({puzzleId,title:'Team',issuedAt:'2026-12-23T00:00:00Z'}));
  vi.mocked(listVerifiedCreatorCreations).mockResolvedValue({creations,nextCursor:CURSOR});
  const data = [{puzzle_id:PUZZLE,private:UUID}];
  const abortSignal = vi.fn().mockResolvedValue({data,count:1});
  const query = {select:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),abortSignal};
  const from = vi.fn(()=>query);
  const read = async () => {
    vi.mocked(createServerSupabaseClient).mockReturnValueOnce({from} as unknown as ReturnType<typeof createServerSupabaseClient>);
    return (await GET(request('?q=Team&cursor='+encodeURIComponent(CURSOR)))).json();
  };
  expect((await read()).creations).toEqual(creations);
  expect(from).not.toHaveBeenCalled();
  vi.stubEnv('COMMUNITY_LINEUPS_ENABLED','true');
  expect((await read()).creations).toEqual(creations.map((row,i)=>({...row,listed:i===0})));
  expect(from.mock.calls).toEqual([['community_current']]);
  expect(query.select).toHaveBeenCalledWith('puzzle_id',{count:'exact'});
  expect(query.in).toHaveBeenCalledWith('puzzle_id',creations.map(row=>row.puzzleId));
  expect(query.eq).toHaveBeenCalledWith('state','public');
  for (const result of [{error:{message:UUID},data,count:1},{data,count:2},{data:[{puzzle_id:UUID}],count:1}]) {
    abortSignal.mockResolvedValueOnce(result);
    expect((await read()).creations).toEqual(creations);
  }
});

it('returns saved links even if both optional reads never settle',async()=>{
  vi.useFakeTimers();
  vi.stubEnv('COMMUNITY_LINEUPS_ENABLED','true');
  vi.stubEnv('CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED','true');
  vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','true');
  try{
    const creations=[{puzzleId:PUZZLE,title:'NY Lefties',issuedAt:'2026-12-23T00:00:00Z'}];
    vi.mocked(listVerifiedCreatorCreations).mockResolvedValueOnce({creations,nextCursor:CURSOR});
    const abortSignal=vi.fn((_signal:AbortSignal)=>new Promise<never>(()=>{}));
    const rpc=vi.fn(()=>({abortSignal}));
    const from=()=>({select:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),abortSignal});
    vi.mocked(createServerSupabaseClient).mockReturnValueOnce({rpc,from} as unknown as ReturnType<typeof createServerSupabaseClient>);
    const pending=GET(request());
    await vi.advanceTimersByTimeAsync(1201);
    const response=await pending;
    expect(rpc).toHaveBeenCalledWith('custom_creator_summaries_v1',{p_owner:UUID,p_ids:[PUZZLE]});
    expect(abortSignal.mock.calls.map(([signal])=>signal.aborted)).toEqual([true,true]);
    expect(await response.json()).toMatchObject({creations,nextCursor:CURSOR});
  }finally{vi.useRealTimers();vi.unstubAllEnvs();}
});
