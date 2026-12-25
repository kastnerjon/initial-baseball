import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabasePrimaryDailyAccountCheckpointStore } from './supabasePrimaryDailyAccountCheckpointStore';

const scope = { verifiedAccountId: 'acfa597c-c32a-4d52-8e33-7fa70127cc7f',
  puzzleId: 'daily-2026-12-24-editorial-abcdef01', purpose: 'ranked' as const };
const attemptId = '907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const startedAt = Date.parse('2026-12-24T12:00:00.000Z');
const token = 'primary-daily-signed-attempt-v1.a.b';
const raw = { account_id: scope.verifiedAccountId, attempt_id: attemptId,
  puzzle_id: scope.puzzleId, puzzle_date: '2026-12-24', ruleset_version: 'points-v4',
  purpose: scope.purpose, started_at: new Date(startedAt).toISOString(), revision: 1,
  progression_token: token, terminal_at_bats: null, terminal_browser_digest: null };
function setup(data: unknown = raw) {
  const query = { select: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({data,error:null}) };
  query.select.mockReturnValue(query); query.eq.mockReturnValue(query);
  const from = vi.fn().mockReturnValue(query);
  const rpc = vi.fn().mockResolvedValue({data:{status:'committed',revision:2},error:null});
  const store = createSupabasePrimaryDailyAccountCheckpointStore({from,rpc} as unknown as SupabaseClient);
  return {query,from,rpc,store};
}
const write = { key: {...scope,attemptId}, puzzleDate: '2026-12-24', startedAt,
  expectedRevision: 1, expectedToken: token, nextToken: 'primary-daily-signed-attempt-v1.c.d',
  terminalAtBats: null, terminalBrowserDigest: null };

describe('private Primary account checkpoint repository', () => {
  it('queries only the complete verified scope and decodes one exact private row', async () => {
    const {store,query,from}=setup();
    expect(await store.read(scope)).toEqual({key:{...scope,attemptId},startedAt,revision:1,
      progressionToken:token,terminalAtBats:null,terminalBrowserDigest:null});
    expect(from).toHaveBeenCalledWith('primary_daily_account_checkpoints');
    expect(query.eq.mock.calls).toEqual([
      ['account_id',scope.verifiedAccountId],['puzzle_id',scope.puzzleId],
      ['ruleset_version','points-v4'],['purpose','ranked'],
    ]);
    expect(await setup(null).store.read(scope)).toBeNull();
  });
  it('fails closed on foreign or corrupt returned rows and database errors', async () => {
    for (const data of [{...raw,account_id:attemptId},{...raw,puzzle_id:'wrong'},
      {...raw,revision:28},{...raw,terminal_browser_digest:'a'.repeat(64)}]) {
      await expect(setup(data).store.read(scope)).rejects.toThrow();
    }
    const {store,query,from}=setup();
    query.maybeSingle.mockResolvedValue({data:null,error:{message:'unavailable'}});
    await expect(store.read(scope)).rejects.toThrow();
    from.mockClear();
    await expect(store.read({...scope,puzzleId:'daily-2026-02-30-editorial-abcdef01'})).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });
  it('sends exact predecessor CAS and rejects an inconsistent write acknowledgement', async () => {
    const {store,rpc}=setup();
    expect(await store.advance(write)).toEqual({kind:'committed',revision:2});
    expect(rpc).toHaveBeenCalledWith('advance_primary_daily_account_checkpoint',{
      p_account_id:scope.verifiedAccountId,p_puzzle_id:scope.puzzleId,p_puzzle_date:'2026-12-24',
      p_purpose:'ranked',p_attempt_id:attemptId,p_started_at:new Date(startedAt).toISOString(),
      p_expected_revision:1,p_expected_token:token,p_next_token:write.nextToken,
      p_terminal_at_bats:null,p_terminal_browser_digest:null,
    });
    rpc.mockResolvedValue({data:{status:'conflict'},error:null});
    expect(await store.advance(write)).toEqual({kind:'conflict'});
    rpc.mockResolvedValue({data:{status:'completed'},error:null});
    expect(await store.advance(write)).toEqual({kind:'completed'});
    rpc.mockResolvedValue({data:{status:'committed',revision:3},error:null});
    await expect(store.advance(write)).rejects.toThrow();
    rpc.mockClear();
    await expect(store.advance({...write,expectedToken:null})).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
});
