import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
vi.mock('server-only', () => ({}));
import { verifyForwardPrimaryCutoff } from './serverForwardPrimaryPolicy';

const date='2026-12-07';
function client(data: unknown, error: unknown = null) {
  return { rpc: vi.fn(async () => ({ data, error })) } as unknown as Pick<SupabaseClient, 'rpc'>;
}
describe('database forward release policy', () => {
  it('accepts matching active and inactive policy only', async () => {
    await expect(verifyForwardPrimaryCutoff(client(date),date)).resolves.toBe(date);
    await expect(verifyForwardPrimaryCutoff(client(null),null)).resolves.toBeNull();
    for (const [db,app] of [[date,null],[null,date],['2026-12-08',date]] as const) {
      await expect(verifyForwardPrimaryCutoff(client(db),app)).rejects.toThrow('policy mismatch');
    }
  });
  it('permits absent old-schema RPC only when the application is inactive', async () => {
    await expect(verifyForwardPrimaryCutoff(client(null,{code:'PGRST202'}),null)).resolves.toBeNull();
    await expect(verifyForwardPrimaryCutoff(client(null,{code:'PGRST202'}),date)).rejects.toThrow('policy unavailable');
    await expect(verifyForwardPrimaryCutoff(client(null,{code:'42501'}),null)).rejects.toThrow('policy unavailable');
    for (const bad of [undefined, '0000-01-01','2026-02-30',{}]) await expect(verifyForwardPrimaryCutoff(client(bad),null)).rejects.toThrow();
  });
});
