import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
vi.mock('server-only',()=>({}));
vi.mock('../../../../../serverCreatorAccountAuth',()=>({
 creatorAuthConfiguration:vi.fn(()=>({origin:'https://example.test'})),
 creatorAuthClient:vi.fn(()=>({client:{},finish:(r:Response)=>{r.headers.set('cache-control','private, no-store');return r;}})),
 creatorAuthResponse:(r:Response)=>{r.headers.set('cache-control','private, no-store');return r;},
 verifiedCreatorAccount:vi.fn(),
}));
vi.mock('../../../../../serverSupabaseClient',()=>({createServerSupabaseClient:vi.fn(()=>({}))}));
vi.mock('../../../../../serverCustomLineupV2CreatorAttribution',async importOriginal=>{
 const actual=await importOriginal<typeof import('../../../../../serverCustomLineupV2CreatorAttribution')>();
 return {...actual,readCustomLineupMetadata:vi.fn(),setCustomLineupCreatorAlias:vi.fn()};
});
import {GET,POST} from './route';
import {verifiedCreatorAccount,creatorAuthConfiguration} from '../../../../../serverCreatorAccountAuth';
import {createServerSupabaseClient} from '../../../../../serverSupabaseClient';
import {readCustomLineupMetadata,setCustomLineupCreatorAlias} from '../../../../../serverCustomLineupV2CreatorAttribution';
const ID='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const OWNER='123e4567-e89b-42d3-a456-426614174099';
const ctx={params:Promise.resolve({puzzleId:ID})};
const url='https://example.test/api/account/creations/'+ID+'/attribution';
const post=(body:unknown,origin='https://example.test',suffix='')=>new NextRequest(url+suffix,
 {method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
beforeEach(()=>{
 vi.clearAllMocks();
 for(const key of ['CREATOR_AUTH_ENABLED','CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED','CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED'])vi.stubEnv(key,'true');
 vi.mocked(creatorAuthConfiguration).mockReturnValue({origin:'https://example.test',supabaseUrl:'https://qa.supabase.co',key:'publishable'});
 vi.mocked(verifiedCreatorAccount).mockResolvedValue({id:OWNER});
 vi.mocked(setCustomLineupCreatorAlias).mockResolvedValue(true);
 vi.mocked(readCustomLineupMetadata).mockResolvedValue({title:'Fixture',creatorAlias:'Guest'});
});
afterEach(()=>vi.unstubAllEnvs());
it('fails closed on disabled flags, cross-origin requests, unsigned users and spoofed payloads',async()=>{
 vi.stubEnv('CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED','false');
 expect((await POST(post({alias:'Guest'}),ctx)).status).toBe(404);
 vi.stubEnv('CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED','true');
 expect((await POST(post({alias:'Guest'},'https://other.test'),ctx)).status).toBe(403);
 expect((await POST(post({alias:'Guest'},'https://example.test','?ownerId=spoof'),ctx)).status).toBe(404);
 vi.mocked(verifiedCreatorAccount).mockResolvedValueOnce(null);
 expect((await POST(post({alias:'Guest'}),ctx)).status).toBe(401);
 expect((await POST(post({alias:'Guest',ownerId:'spoof'}),ctx)).status).toBe(400);
 expect((await POST(post({alias:'x'.repeat(33)}),ctx)).status).toBe(400);
 expect(createServerSupabaseClient).not.toHaveBeenCalled();
});
it('uses only the verified owner and returns safe no-store alias projections',async()=>{
 const response=await POST(post({alias:' Guest '}),ctx);
 expect(response.status).toBe(200);
 expect(response.headers.get('cache-control')).toBe('private, no-store');
 expect(await response.json()).toEqual({alias:'Guest'});
 expect(setCustomLineupCreatorAlias).toHaveBeenCalledWith(expect.anything(),ID,OWNER,'Guest');
 expect(await (await POST(post({alias:null}),ctx)).json()).toEqual({alias:null});
 expect(setCustomLineupCreatorAlias).toHaveBeenLastCalledWith(expect.anything(),ID,OWNER,null);
 expect(await (await GET(new NextRequest(url),ctx)).json()).toEqual({alias:'Guest'});
 expect(readCustomLineupMetadata).toHaveBeenCalledWith(expect.anything(),ID,OWNER);
 vi.mocked(setCustomLineupCreatorAlias).mockResolvedValueOnce(false);
 expect((await POST(post({alias:'Other'}),ctx)).status).toBe(404);
 vi.mocked(readCustomLineupMetadata).mockResolvedValueOnce(null);
 expect((await GET(new NextRequest(url),ctx)).status).toBe(404);
 vi.mocked(setCustomLineupCreatorAlias).mockRejectedValueOnce(new Error('PRIVATE SQL'));
 expect(await (await POST(post({alias:'Other'}),ctx)).json()).toEqual({error:'attribution_unavailable'});
});
