import { afterEach, describe, expect, it, vi } from 'vitest';
import { deliverSignedGameCompletion, retryPendingSignedGameCompletions, signedGameResultId } from './signedGameCompletionOutbox';

import { signedGameResolutionTransport } from './useSignedGameCompletion';
afterEach(() => vi.unstubAllGlobals());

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
  it('preserves a private duplicate acknowledgement on initial delivery and reload', async () => {
    const db = storage();
    const post = vi.fn<typeof fetch>(async () => Response.json({ status: 'created', submissionId: id, eligible: false }));
    expect(await deliverSignedGameCompletion(token, db, post)).toBe('private');
    expect(await deliverSignedGameCompletion(token, db, post)).toBe('private');
    await retryPendingSignedGameCompletions(db, post);
    expect(post).toHaveBeenCalledTimes(1);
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

it.each(['request', 'response body'] as const)('bounds a stalled %s, advances the queue, and retries the exact proof', async stall => {
  vi.useFakeTimers();
  try {
    const db = storage();
    const secondAttempt = attempt.slice(0, -2) + 'aa';
    const secondId = 'primary-signed-' + secondAttempt;
    const secondToken = 'primary-daily-signed-attempt-v1.' + Buffer.from(JSON.stringify({ attemptId: secondAttempt })).toString('base64url') + '.proof';
    const prefix = 'initial-baseball:signed-completion:v1:';
    db.setItem(prefix + id, JSON.stringify({ token }));
    db.setItem(prefix + secondId, JSON.stringify({ token: secondToken }));
    let firstSignal: AbortSignal | null | undefined;
    const post = vi.fn<typeof fetch>(async (_url, init) => {
      const sent = JSON.parse(String(init?.body)).progressionToken;
      return Response.json({ status: 'existing', submissionId: signedGameResultId(sent), eligible: true });
    });
    post.mockImplementationOnce(async (_url, init) => {
      firstSignal = init?.signal;
      if (stall === 'request') return new Promise<Response>(() => {});
      return new Response(new ReadableStream<Uint8Array>({ start() {} }));
    });
    const recovery = retryPendingSignedGameCompletions(db, post);
    expect(post).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15_000);
    await recovery;
    expect(firstSignal?.aborted).toBe(true);
    expect(post).toHaveBeenCalledTimes(2);
    expect(JSON.parse(db.getItem(prefix + id)!).token).toBe(token);
    expect(JSON.parse(db.getItem(prefix + id)!).receipt).toBeUndefined();
    expect(JSON.parse(db.getItem(prefix + secondId)!).receipt).toEqual({ submissionId: secondId, eligible: true });
    await retryPendingSignedGameCompletions(db, post);
    expect(post).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String(post.mock.calls[2]![1]?.body)).progressionToken).toBe(token);
    expect(JSON.parse(db.getItem(prefix + id)!).receipt).toEqual({ submissionId: id, eligible: true });
  } finally { vi.useRealTimers(); }
});

it('rotates bounded retry batches even when all older completions are inaccessible', async () => {
  const db = storage();
  const queued = Array.from({length:25},(_,i)=>{
    const attemptId = attempt.slice(0,-2)+String(i).padStart(2,'0');
    return 'primary-daily-signed-attempt-v1.'+Buffer.from(JSON.stringify({attemptId})).toString('base64url')+'.proof';
  });
  for (const token of queued) db.setItem('initial-baseball:signed-completion:v1:'+signedGameResultId(token),JSON.stringify({token}));
  const post=vi.fn<typeof fetch>(async()=>Response.json({}, {status:409}));
  await retryPendingSignedGameCompletions(db,post);
  expect(post).toHaveBeenCalledTimes(20);
  await retryPendingSignedGameCompletions(db,post);
  expect(post).toHaveBeenCalledTimes(40);
  const attempted=new Set(post.mock.calls.map(([,init])=>JSON.parse(String(init?.body)).progressionToken));
  expect(attempted.size).toBe(25);
  expect(db.length).toBe(25);
});

it('serializes unsigned first actions across lineups, not ordinary signed guesses', async () => {
  let tail = Promise.resolve();
  const names: string[] = [];
  const locks = { request<T>(name: string, _options: { mode: 'exclusive' }, task: () => Promise<T>) {
    names.push(name);
    const current = tail.then(task);
    tail = current.then(() => {}, () => {});
    return current;
  } };
  let release!: () => void;
  let entered!: () => void;
  const firstEntered = new Promise<void>(resolve => { entered = resolve; });
  const hold = new Promise<void>(resolve => { release = resolve; });
  const post = vi.fn<typeof fetch>(async () => Response.json({ hintBundle: {} }));
  post.mockImplementationOnce(async () => { entered(); await hold; return Response.json({ hintBundle: {} }); });
  vi.stubGlobal('fetch', post);
  const a = signedGameResolutionTransport(null, { puzzleId: 'a', puzzleDate: '2026-12-22', puzzleNumber: 1 }, locks);
  const b = signedGameResolutionTransport(null, { puzzleId: 'b', puzzleDate: '2026-12-23', puzzleNumber: 2 }, locks);
  const one = a.postJson(a.path, { progressionToken: 'legacy-a' });
  const two = b.postJson(b.path, { progressionToken: 'legacy-b' });
  await firstEntered;
  expect(post).toHaveBeenCalledTimes(1);
  expect(names).toEqual([names[0], names[0]]);
  // A signed request already has browser continuity and must not wait.
  await b.postJson(b.path, { progressionToken: token });
  expect(post).toHaveBeenCalledTimes(2);
  release();
  await Promise.all([one, two]);
  expect(post).toHaveBeenCalledTimes(3);
  expect(names).toHaveLength(2);
});

it('refuses concurrent new signed games without Web Locks but permits already-admitted requests', async () => {
  const post = vi.fn<typeof fetch>(async () => Response.json({ hintBundle: {} }));
  vi.stubGlobal('fetch', post);
  const a = signedGameResolutionTransport(null, undefined, null);
  const b = signedGameResolutionTransport(null, undefined, null);
  await Promise.all([
    expect(a.postJson(a.path, { progressionToken: 'legacy-a', giveUp: true })).rejects.toThrow('browser_update_required'),
    expect(b.postJson(b.path, { progressionToken: 'legacy-b', submittedPlayerId: 'player' })).rejects.toThrow('browser_update_required'),
  ]);
  expect(post).not.toHaveBeenCalled();
  await a.postJson(a.path, { progressionToken: token, giveUp: true });
  expect(post).toHaveBeenCalledTimes(1);
});

it('never falls back to an unlocked first request when a Web Lock rejects', async () => {
  const post = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', post);
  const locks = { async request<T>(): Promise<T> { throw new Error('lock unavailable'); } };
  const transport = signedGameResolutionTransport(null, undefined, locks);
  await expect(transport.postJson(transport.path, { progressionToken: 'legacy' })).rejects.toThrow('lock unavailable');
  expect(post).not.toHaveBeenCalled();
});
 
it.each(['request', 'response body'] as const)('aborts a stalled first admission %s before releasing the credential lock', async stall => {
  vi.useFakeTimers();
  try {
    let tail = Promise.resolve();
    const locks = { request<T>(_name: string, _options: { mode: 'exclusive' }, task: () => Promise<T>) {
      const current = tail.then(task);
      tail = current.then(() => {}, () => {});
      return current;
    } };
    let firstSignal: AbortSignal | null | undefined;
    const post = vi.fn<typeof fetch>(async () => Response.json({ hintBundle: {} }));
    post.mockImplementationOnce(async (_url, init) => {
      firstSignal = init?.signal;
      if (!firstSignal) throw new Error('missing admission signal');
      const stalled = new Promise<never>((_, reject) => {
        firstSignal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
      if (stall === 'request') return stalled;
      return { ok: true, json: () => stalled } as unknown as Response;
    });
    vi.stubGlobal('fetch', post);
    const a = signedGameResolutionTransport(null, undefined, locks);
    const b = signedGameResolutionTransport(null, undefined, locks);
    const one = a.postJson(a.path, { progressionToken: 'legacy-a' });
    const rejected = expect(one).rejects.toMatchObject({ name: 'AbortError' });
    const two = b.postJson(b.path, { progressionToken: 'legacy-b' });
    await vi.advanceTimersByTimeAsync(0);
    expect(post).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15_000);
    await rejected;
    await two;
    expect(firstSignal?.aborted).toBe(true);
    expect(post).toHaveBeenCalledTimes(2);
    await a.postJson(a.path, { progressionToken: token });
    expect(post.mock.calls[2]?.[1]?.signal).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  } finally { vi.useRealTimers(); }
});
