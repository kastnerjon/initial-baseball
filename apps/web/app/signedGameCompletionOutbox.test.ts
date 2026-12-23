import { describe, expect, it, vi } from 'vitest';
import { deliverSignedGameCompletion, retryPendingSignedGameCompletions, signedGameResultId } from './signedGameCompletionOutbox';

const attempt = '123e4567-e89b-42d3-a456-426614174099';
const id = 'primary-signed-' + attempt;
const token = 'primary-daily-signed-attempt-v1.' + Buffer.from(JSON.stringify({ attemptId: attempt })).toString('base64url') + '.proof';
function storage() {
  const rows = new Map<string, string>();
  return { get length() { return rows.size; }, key: (i: number) => [...rows.keys()][i] ?? null,
    getItem: (key: string) => rows.get(key) ?? null, setItem: (key: string, value: string) => { rows.set(key, value); } };
}
const ok = () => Response.json({ status: 'created', submissionId: id, eligible: true });
describe('signed completion outbox', () => {
  it('persists before delivery, survives offline recovery and stops retrying acknowledged proofs', async () => {
    const db = storage();
    const post = vi.fn<typeof fetch>(async () => {
      expect(db.length).toBe(1);
      expect(db.getItem(db.key(0)!)).toContain(token);
      throw new Error('offline');
    });
    expect(await deliverSignedGameCompletion(token, db, post)).toBe('pending');
    post.mockResolvedValueOnce(ok());
    await retryPendingSignedGameCompletions(db, post);
    expect(post).toHaveBeenCalledTimes(2);
    expect(JSON.parse(db.getItem(db.key(0)!)!).receipt).toEqual({ submissionId: id, eligible: true });
    await retryPendingSignedGameCompletions(db, post);
    expect(await deliverSignedGameCompletion(token, db, post)).toBe('saved');
    expect(post).toHaveBeenCalledTimes(2);
  });
  it('does not replace the frozen proof, including after sign-out or an account mismatch', async () => {
    const db = storage(), post = vi.fn<typeof fetch>(async () => Response.json({}, { status: 409 }));
    expect(await deliverSignedGameCompletion(token, db, post)).toBe('pending');
    expect(await deliverSignedGameCompletion(token + 'different', db, post)).toBe('conflict');
    expect(post).toHaveBeenCalledTimes(1);
    post.mockResolvedValueOnce(ok());
    expect(await deliverSignedGameCompletion(token, db, post)).toBe('saved');
  });
  it('coalesces simultaneous sends, fails closed on malformed acknowledgements, and handles blocked storage', async () => {
    const db = storage();
    const post = vi.fn<typeof fetch>(async () => Response.json({ status: 'created', submissionId: 'wrong', eligible: true }));
    expect(await Promise.all([deliverSignedGameCompletion(token, db, post), deliverSignedGameCompletion(token, db, post)])).toEqual(['pending', 'pending']);
    expect(post).toHaveBeenCalledTimes(1);
    expect(await deliverSignedGameCompletion(token, null, post)).toBe('not_saved');
    post.mockResolvedValueOnce(ok());
    expect(await deliverSignedGameCompletion(token, null, post)).toBe('saved');
    expect(signedGameResultId('legacy-token')).toBeNull();
    expect(await deliverSignedGameCompletion('legacy-token', db, post)).toBe('not_saved');
  });
});
