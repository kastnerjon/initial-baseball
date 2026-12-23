// Client delivery only. Parsed token identity is a local storage key, never
// authentication or scoring authority. The server verifies the entire proof.
const PREFIX = 'primary-daily-signed-attempt-v1.';
const STORAGE_PREFIX = 'initial-baseball:signed-completion:v1:';
const MAX_TOKEN = 4096;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
type StoragePort = Pick<Storage, 'getItem' | 'setItem' | 'key' | 'length'>;
export type SignedCompletionDelivery = 'saved' | 'pending' | 'not_saved' | 'conflict';
type Receipt = { submissionId: string; eligible: boolean };
type RecordValue = { token: string; receipt?: Receipt; lastAttemptAt?: number };
const inFlight = new Map<string, Promise<SignedCompletionDelivery>>();

export function isSignedPrimaryGameToken(token: string): boolean {
  return token.startsWith(PREFIX);
}
export function signedGameResultId(token: string): string | null {
  if (!isSignedPrimaryGameToken(token) || token.length > MAX_TOKEN) return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[1] || !parts[2]) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as unknown;
    if (!payload || typeof payload !== 'object' || !('attemptId' in payload)
      || typeof payload.attemptId !== 'string' || !ID.test(payload.attemptId)) return null;
    return 'primary-signed-' + payload.attemptId;
  } catch { return null; }
}
function browserStorage(): StoragePort | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
function decode(raw: string | null, id: string): RecordValue | null {
  if (raw === null) return null;
  const item = JSON.parse(raw) as RecordValue;
  if (!item || typeof item.token !== 'string' || signedGameResultId(item.token) !== id
    || (item.lastAttemptAt !== undefined && (!Number.isSafeInteger(item.lastAttemptAt) || item.lastAttemptAt < 0))
    || (item.receipt !== undefined && (!item.receipt || item.receipt.submissionId !== id
      || typeof item.receipt.eligible !== 'boolean'))) throw new Error('Invalid saved completion.');
  return item;
}
async function submit(token: string, id: string, post: typeof fetch): Promise<Receipt | null> {
  try {
    const response = await post('/api/daily/signed-completion', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      cache: 'no-store', body: JSON.stringify({ progressionToken: token }),
    });
    if (!response.ok) return null;
    const result = await response.json() as Record<string, unknown>;
    if (result.submissionId !== id || typeof result.eligible !== 'boolean'
      || (result.status !== 'created' && result.status !== 'existing')) return null;
    return { submissionId: id, eligible: result.eligible };
  } catch { return null; }
}

/** Synchronously freeze the terminal proof before sending it. The independent
 * outbox survives resetting/replacing the gameplay save. No unacknowledged
 * entry is deleted, and a conflicting branch cannot replace the first proof.
 * If storage fails, still attempt delivery and report failure rather than
 * silently claiming durability. Retries are server-idempotent.
 */
export function deliverSignedGameCompletion(
  token: string, storage: StoragePort | null = browserStorage(), post: typeof fetch = fetch,
): Promise<SignedCompletionDelivery> {
  const id = signedGameResultId(token);
  if (id === null) return Promise.resolve('not_saved');
  const key = STORAGE_PREFIX + id;
  let durable = false;
  try {
    if (storage !== null) {
      const previous = decode(storage.getItem(key), id);
      if (previous !== null && previous.token !== token) return Promise.resolve('conflict');
      if (previous?.receipt) return Promise.resolve('saved');
      if (previous === null) storage.setItem(key, JSON.stringify({ token }));
      durable = true;
    }
  } catch { /* still try the server; do not pretend persistence succeeded */ }
  const existing = inFlight.get(token);
  if (existing !== undefined) return existing;
  // Keep retry ordering durable across reloads, without replacing the proof.
  if (durable) {
    try {
      const current = decode(storage!.getItem(key), id);
      if (current?.token === token && !current.receipt) {
        storage!.setItem(key, JSON.stringify({ ...current, lastAttemptAt: Date.now() }));
      }
    } catch { /* a retry-ordering failure never discards the frozen proof */ }
  }
  const delivery = (async (): Promise<SignedCompletionDelivery> => {
    const receipt = await submit(token, id, post);
    if (receipt === null) return durable ? 'pending' : 'not_saved';
    try {
      const current = storage === null ? null : decode(storage.getItem(key), id);
      if (current?.token === token) storage?.setItem(key, JSON.stringify({ token, receipt }));
    } catch { /* the server committed; a later exact retry is safe */ }
    return 'saved';
  })();
  inFlight.set(token, delivery);
  void delivery.finally(() => { if (inFlight.get(token) === delivery) inFlight.delete(token); });
  return delivery;
}

/** Bounded opportunistic recovery on navigation/reconnect/focus. Failed or
 * other-account entries remain queued; the authenticated server decides scope.
 */
export async function retryPendingSignedGameCompletions(
  storage: StoragePort | null = browserStorage(), post: typeof fetch = fetch,
): Promise<void> {
  if (!storage) return;
  const pending: { token: string; lastAttemptAt: number; key: string }[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(STORAGE_PREFIX)) continue;
      try {
        const item = decode(storage.getItem(key), key.slice(STORAGE_PREFIX.length));
        if (item && !item.receipt) pending.push({ token: item.token, lastAttemptAt: item.lastAttemptAt ?? 0, key });
      } catch { /* never discard an unreadable record automatically */ }
    }
  } catch { return; }
  // A permanently inaccessible old account must not starve newer completions.
  // Each recovery remains bounded; least recently attempted entries go first.
  pending.sort((a, b) => a.lastAttemptAt - b.lastAttemptAt || a.key.localeCompare(b.key));
  for (const item of pending.slice(0, 20)) await deliverSignedGameCompletion(item.token, storage, post);
}
