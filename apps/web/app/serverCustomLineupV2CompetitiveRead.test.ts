import { describe,expect,it,vi } from 'vitest';
vi.mock('server-only',()=>({}));
import { createCustomLineupV2AttemptBrowserCredential } from './customNineAttemptBrowserCredential';
import { createCustomLineupV2CreatorBrowserMarker } from './customNineCreatorBrowser';
import { createServerCustomLineupV2CompetitiveRead } from './serverCustomLineupV2CompetitiveRead';

const ID='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const SECRET='private-custom-comparison-secret-with-more-than-32-characters';
const credential=createCustomLineupV2AttemptBrowserCredential(SECRET).issue(ID,'https://example.test');
const COOKIE=credential.setCookie.split(';')[0]!;
const snapshot={atBatCount:1,ownPoints:4,ownRank:1,ownDisplayName:null,eligibleCount:1,
  buckets:[],leaderboard:[{rank:1,points:4,displayName:null,isSelf:true}]};
function setup(enabled=true){
  const environment={CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED:'true',
    CUSTOM_LINEUP_V2_COMPARISON_READ_ENABLED:enabled?'true':'false'};
  const read=vi.fn(async (_id:string,_digest:string,_env:typeof environment):Promise<unknown>=>snapshot);
  const getSecret=vi.fn(()=>SECRET);
  return {read,getSecret,service:createServerCustomLineupV2CompetitiveRead({
    environment,dependencies:{getSecret,read:(id,digest)=>read(id,digest,environment)}})};
}
describe('Custom competitive read authority',()=>{
  it('gates off before secret or persistence and rejects foreign/creator credentials',async()=>{
    const disabled=setup(false);
    expect(await disabled.service.read(ID,COOKIE)).toEqual({kind:'disabled'});
    expect(disabled.getSecret).not.toHaveBeenCalled();
    const s=setup();
    expect(await s.service.read('bad',COOKIE)).toEqual({kind:'not_found'});
    const marker=createCustomLineupV2CreatorBrowserMarker(SECRET).creatorCookie(ID,'https://example.test').split(';')[0]!;
    for(const cookie of [null,COOKIE+'; '+marker,COOKIE+'; '+COOKIE]) {
      expect(await s.service.read(ID,cookie)).toEqual({kind:'invalid_credential'});
    }
    expect(s.read).not.toHaveBeenCalled();
  });
  it('uses only the credential-derived digest and fails closed on ineligible or corrupt rows',async()=>{
    const s=setup();
    expect(await s.service.read(ID,COOKIE)).toEqual({kind:'ready',snapshot});
    expect(s.read).toHaveBeenCalledWith(ID,credential.browserKeyDigest,expect.anything());
    s.read.mockResolvedValueOnce(null);
    expect(await s.service.read(ID,COOKIE)).toEqual({kind:'invalid_credential'});
    s.read.mockResolvedValueOnce({...snapshot,privateAnswer:'hidden'});
    await expect(s.service.read(ID,COOKIE)).rejects.toThrow('Private Custom comparisons unavailable.');
    s.read.mockRejectedValueOnce(new Error('PRIVATE SQL'));
    await expect(s.service.read(ID,COOKIE)).rejects.toThrow('Private Custom comparisons unavailable.');
  });
});
