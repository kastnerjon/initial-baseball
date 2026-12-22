import {expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {decodeCustomCreatorAlias,decodeCustomLineupMetadata,isCustomLineupCreatorAttributionEnabled} from './serverCustomLineupV2CreatorAttribution';
it('requires exact opt-in, trims aliases and treats null as withdrawal',()=>{
 expect(isCustomLineupCreatorAttributionEnabled({})).toBe(false);
 expect(isCustomLineupCreatorAttributionEnabled({CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED:'true'})).toBe(false);
 expect(isCustomLineupCreatorAttributionEnabled({CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED:'true',CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED:'true'})).toBe(false);
 expect(isCustomLineupCreatorAttributionEnabled({CREATOR_AUTH_ENABLED:'true',CUSTOM_LINEUP_CREATOR_ATTRIBUTION_ENABLED:'true',CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED:'true'})).toBe(true);
 expect(decodeCustomCreatorAlias({alias:'  Guest  '})).toEqual({alias:'Guest'});
 expect(decodeCustomCreatorAlias({alias:null})).toEqual({alias:null});
 for(const v of [{alias:''},{alias:'A\nB'},{alias:'x',ownerId:'spoof'},{}])expect(decodeCustomCreatorAlias(v)).toBeNull();
});
it('returns only a validated title and consented alias',()=>{
 expect(decodeCustomLineupMetadata({title:'Mets Legends',creatorAlias:null})).toEqual({title:'Mets Legends',creatorAlias:null});
 expect(decodeCustomLineupMetadata({title:null,creatorAlias:'Guest'})).toEqual({title:null,creatorAlias:'Guest'});
 expect(()=>decodeCustomLineupMetadata({title:'Mets',creatorAlias:'Guest',creatorAccountId:'private'})).toThrow();
 expect(()=>decodeCustomLineupMetadata({title:'Mets',creatorAlias:' bad '})).toThrow();
});
