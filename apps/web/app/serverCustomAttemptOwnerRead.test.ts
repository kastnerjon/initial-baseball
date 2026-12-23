import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
vi.mock('server-only',()=>({}));
const mocks=vi.hoisted(()=>({from:vi.fn(),select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn()}));
vi.mock('./serverSupabaseClient',()=>({createServerSupabaseClient:()=>({from:mocks.from})}));
import { permitsCustomAttemptRead } from './serverCustomAttemptOwnerRead';
import { createCustomLineupV2AttemptBrowserCredential } from './customNineAttemptBrowserCredential';
const SECRET='test-secret-for-scoped-custom-attempt-1234567890';
const ID='custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const A='123e4567-e89b-42d3-a456-426614174099',B='123e4567-e89b-42d3-a456-426614174098';
const browser=createCustomLineupV2AttemptBrowserCredential(SECRET).issue(ID,'https://example.test');
const COOKIE=browser.setCookie.split(';')[0]!;
beforeEach(()=>{
  vi.clearAllMocks();vi.stubEnv('DAILY_PROGRESSION_SECRET',SECRET);
  mocks.from.mockReturnValue({select:mocks.select});mocks.select.mockReturnValue({eq:mocks.eq});
  mocks.eq.mockReturnValue({eq:mocks.eq,maybeSingle:mocks.maybeSingle});
  mocks.maybeSingle.mockResolvedValue({data:{result_account_bound:true,result_account_id:A,result_account_verified_revision:2,revision:2},error:null});
});
afterEach(()=>vi.unstubAllEnvs());
describe('Custom personal result read scope',()=>{
  it('requires the signed browser capability and verified original account for bound results',async()=>{
    expect(await permitsCustomAttemptRead(ID,COOKIE,A)).toBe(true);
    expect(await permitsCustomAttemptRead(ID,COOKIE,B)).toBe(false);
    expect(await permitsCustomAttemptRead(ID,COOKIE,null)).toBe(false);
    expect(mocks.eq).toHaveBeenCalledWith('browser_key_digest',browser.browserKeyDigest);
    expect(await permitsCustomAttemptRead(ID,COOKIE+'x',A)).toBe(false);
    expect(mocks.from).toHaveBeenCalledTimes(3);
  });
  it('preserves genuinely unbound guest access and never permits tombstones',async()=>{
    mocks.maybeSingle.mockResolvedValueOnce({data:{result_account_bound:false,result_account_id:null,result_account_verified_revision:null,revision:1},error:null});
    expect(await permitsCustomAttemptRead(ID,COOKIE,null)).toBe(true);
    mocks.maybeSingle.mockResolvedValue({data:{result_account_bound:true,result_account_id:null,result_account_verified_revision:null,revision:2},error:null});
    expect(await permitsCustomAttemptRead(ID,COOKIE,A)).toBe(false);
    expect(await permitsCustomAttemptRead(ID,COOKIE,null)).toBe(false);
  });
});
