import { expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import type { SupabaseClient } from '@supabase/supabase-js';
import { readAccountProfile, saveAccountProfile } from './serverAccountProfile';

const accountId = '123e4567-e89b-42d3-a456-426614174099';
const asDb = (value: unknown) => value as SupabaseClient;
it('reads only the verified account projection and does not create a default row', async () => {
  const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  const db = asDb({ from });
  expect(await readAccountProfile(db, accountId)).toEqual({ alias: null, showAnonymous: false });
  expect(from).toHaveBeenCalledWith('account_profiles');
  expect(select).toHaveBeenCalledWith('display_alias,show_anonymous');
  expect(eq).toHaveBeenCalledWith('account_id', accountId);
  maybeSingle.mockResolvedValueOnce({ data: { display_alias: 'Captain', show_anonymous: true }, error: null });
  expect(await readAccountProfile(db, accountId)).toEqual({ alias: 'Captain', showAnonymous: true });
  maybeSingle.mockResolvedValueOnce({ data: { display_alias: ' invalid ', show_anonymous: true }, error: null });
  await expect(readAccountProfile(db, accountId)).rejects.toThrow('Invalid profile');
});
it('atomically writes only alias and anonymity for the supplied verified account', async () => {
  const single = vi.fn().mockResolvedValue({ data: { display_alias: null, show_anonymous: true }, error: null });
  const select = vi.fn(() => ({ single }));
  const upsert = vi.fn(() => ({ select }));
  const from = vi.fn(() => ({ upsert }));
  const db = asDb({ from });
  expect(await saveAccountProfile(db, accountId, { alias: null, showAnonymous: true }))
    .toEqual({ alias: null, showAnonymous: true });
  expect(upsert).toHaveBeenCalledTimes(1);
  expect(upsert).toHaveBeenCalledWith({
    account_id: accountId, display_alias: null, show_anonymous: true, updated_at: expect.any(String),
  }, { onConflict: 'account_id' });
  expect(select).toHaveBeenCalledWith('display_alias,show_anonymous');
  single.mockResolvedValueOnce({ error: { message: 'PRIVATE SQL' }, data: null });
  await expect(saveAccountProfile(db, accountId, { alias: 'Captain', showAnonymous: false }))
    .rejects.toThrow('Profile unavailable');
});
