import { decodeCustomActiveComparison, decodeCustomCompetitiveSnapshot,
  type CustomActiveComparison, type CustomCompetitiveSnapshot } from './customCompetitiveSnapshot';

const V2_ID=/^custom-lineup-v2-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The attempt cookie alone is authority; no result ID, score or body. */
async function readComparison(puzzleId: string, signal: AbortSignal | undefined,
  fetcher: typeof fetch, active: boolean, expectedAccount?: string | null): Promise<unknown> {
  if(!V2_ID.test(puzzleId)) throw new Error('Invalid Custom lineup.');
  const init: RequestInit & {cache:'no-store';referrerPolicy:'no-referrer'}={
    method:'POST',credentials:'same-origin',cache:'no-store',referrerPolicy:'no-referrer',
    ...(signal===undefined?{}:{signal}),
    ...(active || expectedAccount !== undefined ? { headers: {
      ...(active ? { 'x-ib-comparison': 'active-v1' } : {}),
      ...(expectedAccount === undefined ? {} : { 'x-expected-account-id': expectedAccount ?? 'guest' }),
    } } : {}),
  };
  const response=await fetcher('/api/custom-lineup/challenges/'+puzzleId+'/attempt/comparison',init);
  if(!response.ok) throw new Error('Custom comparison unavailable.');
  return response.json();
}

export async function readCustomCompetitiveSnapshot(puzzleId: string, signal?: AbortSignal,
  fetcher: typeof fetch = fetch, expectedAccount?: string | null): Promise<CustomCompetitiveSnapshot> {
  return decodeCustomCompetitiveSnapshot(await readComparison(puzzleId, signal, fetcher, false, expectedAccount));
}

export async function readCustomActiveComparison(puzzleId: string, signal: AbortSignal,
  fetcher: typeof fetch = fetch, expectedAccount?: string | null): Promise<CustomActiveComparison> {
  return decodeCustomActiveComparison(await readComparison(puzzleId, signal, fetcher, true, expectedAccount));
}
