import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@initial-baseball/engine', () => ({
  prepareCanonicalPlayerSearch: vi.fn(() => lookup),
}));
vi.mock('../../../serverCanonicalData', () => ({
  getCanonicalSearchCandidates: vi.fn(),
}));

const lookup = vi.fn(() => []);

import { prepareCanonicalPlayerSearch } from '@initial-baseball/engine';
import { getCanonicalSearchCandidates } from '../../../serverCanonicalData';
let GET: typeof import('./route').GET;

function search(query: string): ReturnType<typeof GET> {
  return GET(new Request('https://example.test/api/players/search?q=' + encodeURIComponent(query)));
}

beforeEach(async () => {
  vi.resetModules();
  ({ GET } = await import('./route'));
  vi.clearAllMocks();
  vi.mocked(getCanonicalSearchCandidates).mockReturnValue([]);
});

describe('public canonical player search request bound', () => {
  it.each(['', ' ', '   \t  '])('short-circuits empty query %j before canonical data lookup', async query => {
    const result = search(query);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ results: [] });
    expect(getCanonicalSearchCandidates).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
  });

  it('accepts and trims ordinary player names without changing the existing result shape', async () => {
    const result = search('  Aaron Judge  ');
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ results: [] });
    expect(lookup).toHaveBeenCalledWith('Aaron Judge', { preferExactNames: false });
  });

  it('prepares once and keeps lineup priorities separate from guesses', () => {
    search('Aaron');
    GET(new Request('https://example.test/api/players/search?context=lineup&q=Judge'));
    expect(getCanonicalSearchCandidates).toHaveBeenCalledOnce();
    expect(prepareCanonicalPlayerSearch).toHaveBeenCalledOnce();
    expect(lookup.mock.calls).toEqual([
      ['Aaron', { preferExactNames: false }],
      ['Judge', { preferExactNames: true }],
    ]);
  });

  it('allows the existing 100-character client ceiling', async () => {
    const query = 'a'.repeat(100);
    const result = search(query);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ results: [] });
    expect(lookup).toHaveBeenCalledWith(query, { preferExactNames: false });
  });

  it.each([101, 4096])('rejects %i-character inputs before canonical lookup', async length => {
    const result = search('x'.repeat(length));
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ results: [] });
    expect(getCanonicalSearchCandidates).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
  });

  it('does not reject a 100-character query merely for surrounding whitespace', async () => {
    const query = 'x'.repeat(100);
    const result = search('  ' + query + '  ');
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ results: [] });
    expect(lookup).toHaveBeenCalledWith(query, { preferExactNames: false });
  });
});
