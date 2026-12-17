import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('./serverAuthoritativeOriginalPrimary', () => ({ readMarkedOriginalPrimary: vi.fn() }));

import { readFeaturedLineups } from './serverFeaturedLineups';
import type { FeaturedLineupReference } from './featuredLineup';
import type { OfficialDailyCatalogEdition } from './serverOfficialDailyEditionCatalog';

const date = '2026-12-16';
const NOW = new Date('2026-12-16T20:00:00Z');
const named = (n: number, puzzleDate = date): FeaturedLineupReference => ({
  kind: 'named', puzzleId: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd' + n.toString().padStart(2, '0'), puzzleDate,
});
const primary: FeaturedLineupReference = { kind: 'original-primary', puzzleDate: '2026-12-15', puzzleId: 'daily-2026-12-15-editorial-12345678' };
const environment = {
  FEATURED_LINEUP_TICKER_ENABLED: 'true', VERCEL_ENV: 'production',
  OFFICIAL_DAILY_EDITION_PRACTICE_UI_ENABLED: 'true', OFFICIAL_DAILY_EDITION_HTTP_ENABLED: 'true',
  OFFICIAL_DAILY_EDITION_PRIVATE_RUNTIME_ENABLED: 'true', OFFICIAL_DAILY_EDITION_ARCHIVE_ENABLED: 'true',
  OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED: 'true', OFFICIAL_DAILY_EDITION_COMPETITIVE_HTTP_ENABLED: 'true',
  OFFICIAL_DAILY_COMPETITIVE_PRODUCTION_ENABLED: 'true', ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED: 'true',
  ORIGINAL_PRIMARY_ARCHIVE_REPLAY_ENABLED: 'true',
};
const edition = (ref: FeaturedLineupReference, competitionMode: 'ranked' | 'legacy-practice' = 'ranked'): OfficialDailyCatalogEdition => ({
  puzzleId: ref.puzzleId, puzzleDate: ref.puzzleDate, puzzleNumber: 234, editionNumber: 2, editionKey: 'named',
  title: 'Named', competitionMode,
});
function setup(refs: FeaturedLineupReference[]) {
  const createClient = vi.fn(() => ({} as SupabaseClient));
  const readSelection = vi.fn(async (): Promise<{ refs: FeaturedLineupReference[]; rejected: number } | null> => ({ refs, rejected: 0 }));
  const readNamed = vi.fn(async (_: SupabaseClient, id: string, d?: string) =>
    edition(refs.find(r => r.puzzleId === id && r.puzzleDate === d)!));
  const readOriginal = vi.fn(async () => ({ id: primary.puzzleId, puzzleDate: primary.puzzleDate } as never));
  return { environment, now: () => NOW, createClient, readSelection, readNamed, readOriginal, observe: vi.fn() };
}

describe('optional featured metadata', () => {
  it('does not construct a client when disabled; intentional empty stays empty', async () => {
    const o = setup([]);
    expect(await readFeaturedLineups({ ...o, environment: {} })).toEqual([]);
    expect(o.createClient).not.toHaveBeenCalled();
    expect(await readFeaturedLineups(o)).toEqual([]);
    expect(o.readNamed).not.toHaveBeenCalled();
    expect(o.observe).toHaveBeenLastCalledWith(expect.objectContaining({ selection: 'configured', configured: 0, providerFailures: 0 }));
    o.readSelection.mockResolvedValueOnce(null);
    expect(await readFeaturedLineups(o)).toEqual([]);
    expect(o.observe).toHaveBeenLastCalledWith(expect.objectContaining({ selection: 'uninitialized' }));
    o.readSelection.mockRejectedValueOnce(new Error('PRIVATE_PROVIDER_MESSAGE'));
    expect(await readFeaturedLineups(o)).toEqual([]);
    expect(o.observe).toHaveBeenLastCalledWith(expect.objectContaining({ selection: 'unavailable', providerFailures: 1 }));
    expect(JSON.stringify(o.observe.mock.calls)).not.toContain('PRIVATE_PROVIDER_MESSAGE');
  });

  it('reuses exact admission, omits future/current replay, and preserves good targets after a failed one', async () => {
    const o = setup([named(1), named(2), primary, named(3, '2026-12-17'), named(4),
      { ...primary, puzzleDate: date, puzzleId: 'daily-2026-12-16-editorial-12345678' }]);
    o.readNamed.mockImplementation(async (_, id) => {
      if (id === named(2).puzzleId) throw new Error('private provider failure');
      if (id === named(4).puzzleId) return edition(named(4), 'legacy-practice');
      return { ...edition(named(1)), privateRoster: 'hidden' };
    });
    const tiles = await readFeaturedLineups(o);
    expect(tiles.map(t => [t.puzzleId, t.practice])).toEqual([[named(1).puzzleId, false], [primary.puzzleId, false], [named(4).puzzleId, true]]);
    expect(tiles[1]?.href).toContain('/archive/original/2026-12-15/');
    expect(JSON.stringify(tiles)).not.toContain('hidden');
    expect(o.readNamed).not.toHaveBeenCalledWith(expect.anything(), named(3).puzzleId, expect.anything(), expect.anything(), expect.anything());
    expect(o.readOriginal).toHaveBeenCalledTimes(1);
    expect(o.observe).toHaveBeenLastCalledWith(expect.objectContaining({ selection: 'configured', configured: 6, resolved: 3, omitted: 2, providerFailures: 1 }));
    expect(JSON.stringify(o.observe.mock.calls)).not.toContain(named(2).puzzleId);
  });

  it('never downgrades stored ranked editions and rejects mismatched IDs or reserved edition one', async () => {
    const o = setup([named(1), named(2), named(3), named(4)]);
    o.readNamed.mockImplementation(async (_, id) => id === named(1).puzzleId ? edition(named(1))
      : id === named(2).puzzleId ? edition(named(2), 'legacy-practice')
      : id === named(3).puzzleId ? { ...edition(named(3), 'legacy-practice'), editionNumber: 1 }
      : edition(named(2), 'legacy-practice'));
    expect((await readFeaturedLineups({ ...o, environment: { ...environment, OFFICIAL_DAILY_COMPETITIVE_PRODUCTION_ENABLED: 'false' } })).map(t => t.puzzleId)).toEqual([named(2).puzzleId]);
  });

  it('does not resolve named targets through the legacy competition reader', async () => {
    const o = setup([named(1), primary]);
    const tiles = await readFeaturedLineups({ ...o, environment: { ...environment, OFFICIAL_DAILY_ISSUANCE_BOUND_COMPETITION_ENABLED: 'false' } });
    expect(tiles.map(t => t.puzzleId)).toEqual([primary.puzzleId]);
    expect(o.readNamed).not.toHaveBeenCalled();
  });

  it('aborts actual provider work at deadline, retaining independently verified tiles', async () => {
    vi.useFakeTimers();
    try {
      const o = setup([named(1), named(2)]);
      let observed: AbortSignal | undefined;
      const slow = vi.fn(async (_: SupabaseClient, id: string, _d?: string, _now?: Date, signal?: AbortSignal) => {
        if (id === named(2).puzzleId) return edition(named(2));
        observed = signal;
        return new Promise<null>(resolve => signal?.addEventListener('abort', () => resolve(null), { once: true }));
      });
      const pending = readFeaturedLineups({ ...o, readNamed: slow });
      await vi.advanceTimersByTimeAsync(1200);
      expect((await pending).map(t => t.puzzleId)).toEqual([named(2).puzzleId]);
      expect(observed?.aborted).toBe(true);
      expect(o.observe).toHaveBeenLastCalledWith(expect.objectContaining({ timedOut: true, resolved: 1 }));
    } finally { vi.useRealTimers(); }
  });

  it('discards a Pacific midnight crossing and disconnects', async () => {
    const o = setup([named(1)]);
    let calls = 0;
    expect(await readFeaturedLineups({ ...o, now: () => ++calls === 1 ? NOW : new Date('2026-12-17T08:01:00Z') })).toEqual([]);
    const controller = new AbortController(); controller.abort();
    expect(await readFeaturedLineups({ ...o, signal: controller.signal })).toEqual([]);
  });
});

it('limits concurrent real optional provider reads and aborts on client disconnect', async () => {
  vi.useFakeTimers();
  try {
    const o = setup(Array.from({ length: 12 }, (_, n) => named(n + 1)));
    let active = 0, peak = 0;
    const observed: AbortSignal[] = [];
    const readNamed = vi.fn(async (_: SupabaseClient, _id: string, _date?: string, _now?: Date, signal?: AbortSignal) => {
      active++; peak = Math.max(peak, active);
      if (!signal) throw new Error('Missing cancellation');
      observed.push(signal);
      return new Promise<null>(resolve => signal.addEventListener('abort', () => { active--; resolve(null); }, { once: true }));
    });
    const controller = new AbortController();
    const requests = [1, 2, 3, 4].map(() => readFeaturedLineups({ ...o, readNamed, signal: controller.signal }));
    await vi.advanceTimersByTimeAsync(50);
    expect(peak).toBeLessThanOrEqual(6);
    expect(peak).toBeGreaterThan(0);
    controller.abort();
    expect(await Promise.all(requests)).toEqual([[], [], [], []]);
    expect(observed.every(s => s.aborted)).toBe(true);
    expect(active).toBe(0);
  } finally { vi.useRealTimers(); }
});

it('fixed endpoint rejects caller lookup inputs and never caches public metadata', async () => {
  const { GET } = await import('./api/featured-lineups/route');
  const rejected = await GET(new Request('https://example.test/api/featured-lineups?id=private'));
  expect(rejected.status).toBe(400);
  expect(rejected.headers.get('cache-control')).toBe('no-store');
  expect(await rejected.json()).toEqual({ tiles: [] });
  const result = await GET(new Request('https://example.test/api/featured-lineups'));
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(await result.json()).toEqual({ tiles: [] });
});
