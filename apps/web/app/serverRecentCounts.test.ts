import { afterEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
const {rpc,directory} = vi.hoisted(()=>({ rpc:vi.fn(), directory:vi.fn() }));
vi.mock('./serverSupabaseClient',()=>({createServerSupabaseClient:()=>({rpc})}));
vi.mock('./serverCommunity',()=>({readCommunity:directory}));
vi.mock('./dailyNineComparisonHttp',()=>({isDailyNineComparisonReadApiEnabled:()=>true}));
import { recentWithCounts } from './serverRecentCounts';

const official = Array.from({length:32},(_,i)=>({
  puzzleId:'daily-ed-v1-907f33db-c38f-43c3-8e6b-'+String(i+1).padStart(12,'0'),
  puzzleDate:'2027-01-04', puzzleNumber:253, title:'Same', primary:false, href:'/', plays:null, rank:null,
}));
const custom = {creator:'Name',creatorKey:'key',publishedAt:'2027-01-04T00:00:00Z',atBats:3,
  puzzleId:'custom',title:'Same',plays:null,rank:null};
const signal = new AbortController().signal;
afterEach(()=>{vi.useRealTimers();vi.resetAllMocks();});

it('joins exact identities in bounded batches and projects only the lifetime count',async()=>{
  directory.mockResolvedValue({items:[{puzzleId:'custom',plays:25,average:18}]});
  rpc.mockImplementation((name,{p_keys:keys})=>({abortSignal:async()=>({
    data:keys.map((key:{id:string})=>({...key,buckets:key.id===official[31]!.puzzleId?[{points:12,result_count:7}]:[]})),error:null,
  })}));
  const result = await recentWithCounts([...official,custom],signal);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(directory).toHaveBeenCalledTimes(1);
  expect(result).toEqual([...official.map((row,i)=>({...row,lifetimePlays:i===31?7:0})),{...custom,lifetimePlays:25}]);
});

it('keeps the list without inventing zero on malformed or stalled optional data',async()=>{
  vi.useFakeTimers();
  directory.mockReturnValue(new Promise(()=>{}));
  rpc.mockReturnValue({abortSignal:async()=>({data:[{id:'wrong'}],error:null})});
  const rows=[official[0]!,custom];
  const result=recentWithCounts(rows,signal);
  await vi.advanceTimersByTimeAsync(900);
  expect(await result).toEqual(rows);
});
