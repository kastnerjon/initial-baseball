// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DailyNineLeaderboard } from './DailyNineLeaderboard';

const puzzle = { id: 'daily-ed-v1-907f33db-c38f-43c3-8e6b-a3aaf19bbd08', puzzleDate: '2026-12-21', puzzleNumber: 239 };
const own = { displayName: 'Anonymous', points: 12, rank: 11 };
const fetchMock = vi.fn<typeof fetch>();
let host: HTMLDivElement, root: Root;
(globalThis as Record<string, unknown>).React = React;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function response(hasStoredName: boolean) {
  return new Response(JSON.stringify({ automaticEntries: true, totalEntries: 11,
    leaders: [{ displayName: 'Leader', points: 36, rank: 1 }],
    ownEntry: { ...own, hasStoredName } }));
}

describe('automatic Daily leaderboard mounted behavior', () => {
  it.each([false, true])('shows own rank outside Top 10 and only names an unset entry (%s)', async stored => {
    fetchMock.mockImplementation(async () => response(stored));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={puzzle} officialEdition />); });
    expect(host.textContent).toContain('Your rank: #11 of 11');
    expect(host.textContent).toContain('11 entries');
    expect(host.querySelector('form') !== null).toBe(!stored);
    if (!stored) expect(host.textContent).toContain('Save name');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('waits for the server mode before showing the legacy score form', async () => {
    let finish!: (response: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>(resolve => { finish = resolve; }));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={puzzle} officialEdition />); });
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).toContain('Loading leaderboard');
    await act(async () => { finish(new Response(JSON.stringify({ totalEntries: 0, leaders: [], ownEntry: null }))); });
    expect(host.querySelector('form')).not.toBeNull();
    expect(host.textContent).toContain('Submit score');
  });
  it('does not offer a name while eligibility is unavailable', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 503 }));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={puzzle} officialEdition />); });
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).toContain('Leaderboard unavailable');
  });
  it('does not offer a name for an automatic entry without an own rank', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({
      automaticEntries: true, totalEntries: 0, leaders: [], ownEntry: null,
    })));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={puzzle} officialEdition />); });
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).toContain('No eligible scores yet');
  });
  it('does not show naming or personal rank during active play', async () => {
    fetchMock.mockImplementation(async () => response(false));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={puzzle} officialEdition viewOnly />); });
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).not.toContain('Your rank:');
    expect(host.textContent).toContain('Eligible first attempts appear automatically');
  });
});
