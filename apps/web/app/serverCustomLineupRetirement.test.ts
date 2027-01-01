import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, expect, it, vi } from 'vitest';
import { createSupabaseCustomLineupV2ReservationRepository } from './supabaseCustomLineupV2ReservationRepository';
import { selectCanonicalCustomAttempt } from './serverCanonicalCustomAttempt';
import { handleCustomLineupV2GameplayPost } from './serverCustomLineupV2GameplayHttp';
import { RetiredCustomLineup } from './serverCustomLineupRetirement';

const { bootstrap, service } = vi.hoisted(() => ({ bootstrap: vi.fn(), service: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('./serverSupabaseClient', () => ({createServerSupabaseClient: service}));
vi.mock('./serverCustomLineupV2AttemptBootstrap', () => ({
  createServerCustomLineupV2AttemptBootstrap: () => ({bootstrap}),
}));
const puzzleId = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const account = '123e4567-e89b-42d3-a456-426614174099';
const key = {challengeId:puzzleId, browserKeyDigest:'b'.repeat(64)};
const preview = {kind:'preview',bootstrap:{progressionToken:'private',atBats:[{initials:'AB'}]}};

async function open() {
  vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','true');
  const request = new Request('https://example.test/api/custom-lineup/challenges/'+puzzleId+'/attempt/bootstrap',
    {method:'POST',headers:{origin:'https://example.test'}});
  return handleCustomLineupV2GameplayPost(request, {params:Promise.resolve({puzzleId})}, 'bootstrap');
}
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); vi.restoreAllMocks(); });

it.each(['PT410','40001','PT404','42501'])('maps only authoritative retirement from both writers (%s)', async code => {
  const failure = {data:null,error:{code,message:'private'}};
  const rpc = vi.fn().mockResolvedValue(failure);
  const single = vi.fn().mockResolvedValue(failure);
  const db = {rpc,from:() => ({insert:() => ({select:() => ({single})})})} as unknown as SupabaseClient;
  const reserve = createSupabaseCustomLineupV2ReservationRepository(db,1,3,null);
  const log = vi.spyOn(console,'error').mockImplementation(() => {});
  for (const writer of [
    () => reserve.getOrCreate(key,'signed.initial.token'),
    () => selectCanonicalCustomAttempt(account,puzzleId,'signed.initial.token',null,db),
  ]) {
    bootstrap.mockImplementationOnce(writer);
    const response = await open();
    expect(response.status).toBe(code==='PT410' ? 410 : 503);
    expect(await response.json()).toEqual({error:code==='PT410' ? 'lineup_retired' : 'session_unavailable'});
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.has('set-cookie')).toBe(false);
  }
  expect(single).toHaveBeenCalledOnce();
  expect(rpc).toHaveBeenCalledOnce();
  expect(service).not.toHaveBeenCalled();
  if (code==='PT410') expect(log).not.toHaveBeenCalled();
});

it('checks the exact marker on creator previews only, without disclosing the opening or hiding an outage',async () => {
  vi.spyOn(console,'error').mockImplementation(() => {});
  const maybeSingle = vi.fn().mockResolvedValueOnce({data:null,error:null})
    .mockResolvedValueOnce({data:{puzzle_id:puzzleId},error:null})
    .mockResolvedValueOnce({data:null,error:{code:'42501'}})
    .mockResolvedValueOnce({data:{puzzle_id:'other'},error:null});
  const eq=vi.fn(()=>({maybeSingle})), select=vi.fn(()=>({eq})), from=vi.fn(()=>({select}));
  service.mockReturnValue({from});
  bootstrap.mockResolvedValue(preview);
  vi.stubEnv('CUSTOM_LINEUP_RETIREMENT_READ_ENABLED','TRUE');
  expect((await open()).status).toBe(200);
  expect(service).not.toHaveBeenCalled();
  vi.stubEnv('CUSTOM_LINEUP_RETIREMENT_READ_ENABLED','true');
  expect((await open()).status).toBe(200);
  const retired=await open();
  expect(retired.status).toBe(410);
  expect(await retired.json()).toEqual({error:'lineup_retired'});
  expect((await open()).status).toBe(503);
  expect((await open()).status).toBe(503);
  expect(from).toHaveBeenCalledWith('custom_lineup_retirements');
  expect(select).toHaveBeenCalledWith('puzzle_id');
  expect(eq).toHaveBeenCalledWith('puzzle_id',puzzleId);
  bootstrap.mockResolvedValueOnce({kind:'ready',bootstrap:preview.bootstrap,setCookie:null,attemptProgress:{}})
    .mockResolvedValueOnce({kind:'completed',completedAtBats:[],atBats:[]});
  expect((await open()).status).toBe(200);
  expect((await open()).status).toBe(200);
  expect(service).toHaveBeenCalledTimes(4);
});

it('requires the private retirement error and does not trust lookalike thrown values', async () => {
  vi.spyOn(console,'error').mockImplementation(() => {});
  bootstrap.mockRejectedValueOnce({code:'PT410'}).mockRejectedValueOnce(new RetiredCustomLineup());
  expect((await open()).status).toBe(503);
  expect((await open()).status).toBe(410);
});
