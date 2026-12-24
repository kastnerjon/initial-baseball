import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
vi.mock('server-only',()=>({}));
vi.mock('../../../serverCreatorAccountAuth',async importOriginal=>({...await importOriginal<typeof import('../../../serverCreatorAccountAuth')>(),
  creatorAuthClient:vi.fn(()=>({client:{},finish:(response:Response)=>{response.headers.set('cache-control','private, no-store');return response;}})),
  inspectCreatorAccountSession:vi.fn()}));
vi.mock('../../../serverSupabaseClient',()=>({createServerSupabaseClient:vi.fn(()=>({}))}));
vi.mock('../../../serverAccountCustomDrafts',async importOriginal=>({...await importOriginal<typeof import('../../../serverAccountCustomDrafts')>(),
  listAccountCustomDrafts:vi.fn(),readAccountCustomDraft:vi.fn(),saveAccountCustomDraft:vi.fn(),discardAccountCustomDraft:vi.fn()}));
import {GET,POST} from './route';
import {inspectCreatorAccountSession} from '../../../serverCreatorAccountAuth';
import {createServerSupabaseClient} from '../../../serverSupabaseClient';
import {listAccountCustomDrafts,readAccountCustomDraft,saveAccountCustomDraft,discardAccountCustomDraft} from '../../../serverAccountCustomDrafts';
const owner='123e4567-e89b-42d3-a456-426614174099',id='123e4567-e89b-42d3-a456-426614174000',origin='https://game.example';
const payload={title:'Mets draft',slots:[null,null,null],strikeLimit:3 as const};
const saved={kind:'saved' as const,id,revision:1,updatedAt:'2026-12-23T20:00:00Z',payload};
function req(body?:unknown,scope=owner,query='',requestOrigin=origin){
  return new NextRequest(origin+'/api/account/drafts'+query,{method:body===undefined?'GET':'POST',
    headers:{origin:requestOrigin,'x-expected-account-id':scope,'content-type':'application/json'},
    ...(body===undefined?{}:{body:JSON.stringify(body)})});
}
beforeEach(()=>{
  vi.clearAllMocks();vi.stubEnv('CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED','true');vi.stubEnv('CREATOR_AUTH_ENABLED','true');
  vi.stubEnv('CREATOR_AUTH_SITE_URL',origin);vi.stubEnv('SUPABASE_URL','https://qa.supabase.co');vi.stubEnv('SUPABASE_PUBLISHABLE_KEY','sb_publishable_test');
  vi.mocked(inspectCreatorAccountSession).mockResolvedValue({kind:'verified',id:owner});
  vi.mocked(saveAccountCustomDraft).mockResolvedValue(saved);
  vi.mocked(readAccountCustomDraft).mockResolvedValue(saved);
  vi.mocked(listAccountCustomDrafts).mockResolvedValue({accountScope:'a'.repeat(64),drafts:[]});
  vi.mocked(discardAccountCustomDraft).mockResolvedValue('discarded');
});
afterEach(()=>vi.unstubAllEnvs());
it('fails closed on disabled flag, stale scope, foreign origin, guest, and owner selectors before DB',async()=>{
  vi.stubEnv('CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED','false');expect((await GET(req())).status).toBe(404);
  vi.stubEnv('CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED','true');expect((await GET(req(undefined,'other'))).status).toBe(409);
  expect((await GET(req(undefined,owner,'?accountId=other'))).status).toBe(404);
  expect((await POST(req({id,revision:0,payload},owner,'','https://evil.example'))).status).toBe(403);
  vi.mocked(inspectCreatorAccountSession).mockResolvedValueOnce({kind:'guest'});
  expect((await GET(req())).status).toBe(401);
  expect(createServerSupabaseClient).not.toHaveBeenCalled();
});
it('uses verified owner for list, exact reads and revision saves; never accepts supplied owner',async()=>{
  expect(await (await GET(req())).json()).toEqual({accountScope:'a'.repeat(64),drafts:[]});
  expect(listAccountCustomDrafts).toHaveBeenCalledWith(expect.anything(),owner);
  expect(await (await GET(req(undefined,owner,'?id='+id))).json()).toEqual(saved);
  expect(readAccountCustomDraft).toHaveBeenCalledWith(expect.anything(),owner,id);
  expect((await POST(req({id,revision:0,payload,accountId:'other'}))).status).toBe(400);
  const response=await POST(req({id,revision:0,payload}));expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(saveAccountCustomDraft).toHaveBeenCalledWith(expect.anything(),owner,id,0,payload);
  vi.mocked(saveAccountCustomDraft).mockResolvedValueOnce({kind:'conflict'});
  expect((await POST(req({id,revision:1,payload}))).status).toBe(409);
});
it('discards only an exact owned revision; returns conflict without deleting issued facts',async()=>{
  expect(await (await POST(req({action:'discard',id,revision:1}))).json()).toEqual({kind:'discarded'});
  expect(discardAccountCustomDraft).toHaveBeenCalledWith(expect.anything(),owner,id,1);
  vi.mocked(discardAccountCustomDraft).mockResolvedValueOnce('conflict');
  expect((await POST(req({action:'discard',id,revision:1}))).status).toBe(409);
  expect((await POST(req({action:'discard',id,revision:0}))).status).toBe(400);
});
