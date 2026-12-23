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
  it('hides naming during read rollback', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({
      namingPaused: true, totalEntries: 0, leaders: [], ownEntry: null,
    })));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={puzzle} officialEdition />); });
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).toContain('Saving names is temporarily unavailable');
  });
  it('applies the winning immutable name when a competing tab saves first', async () => {
    fetchMock.mockResolvedValueOnce(response(false));
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 409 }));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      automaticEntries: true, totalEntries: 11,
      leaders: [{ displayName: 'Alice', points: 36, rank: 1 }],
      ownEntry: { ...own, displayName: 'Alice', hasStoredName: true },
    })));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={puzzle} officialEdition />); });
    const input = host.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Bob');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelector('button')?.disabled).toBe(false);
    await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).toContain('A name has already been saved for this score.');
  });
  it('does not show naming or personal rank during active play', async () => {
    fetchMock.mockImplementation(async () => response(false));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={puzzle} officialEdition viewOnly />); });
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).not.toContain('Your rank:');
    expect(host.textContent).toContain('Eligible first attempts appear automatically');
  });
});

describe('signed completion leaderboard', () => {
  const signed = { ...puzzle, id: 'daily-2026-12-21-editorial-abcdef01' };
  it('refreshes after delivery, shows account rank and does not ask for a per-game name', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      automaticEntries: true, totalEntries: 0, leaders: [], ownEntry: null,
    }))).mockResolvedValueOnce(response(true));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={signed} signedPrimary deliveryStatus="pending" />); });
    expect(host.querySelector('form')).toBeNull();
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={signed} signedPrimary deliveryStatus="saved" expectedAccountId="123e4567-e89b-42d3-a456-426614174099" />); });
    expect(host.textContent).toContain('Your rank: #11 of 11');
    expect(host.querySelector('form')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]![0])).toContain('scope=public');
    expect(String(fetchMock.mock.calls[1]![0])).toContain('scope=own');
    expect(new Headers(fetchMock.mock.calls[1]![1]?.headers).get('x-expected-account-id')).toBe('123e4567-e89b-42d3-a456-426614174099');
    for (const [, options] of fetchMock.mock.calls) expect(options?.method).toBeUndefined();
  });
  it('does not attribute an earlier winning rank or guest name form to a private duplicate', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ automaticEntries: true, totalEntries: 1,
      leaders: [{ displayName: 'Leader', points: 36, rank: 1 }], ownEntry: null }));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={signed} signedPrimary deliveryStatus="private" />); });
    expect(host.textContent).toContain('Leader');
    expect(String(fetchMock.mock.calls[0]![0])).toContain('scope=public');
    expect(host.textContent).not.toContain('Your rank:');
    expect(host.querySelector('form')).toBeNull();
    expect(host.textContent).toContain('This saved result is noncompetitive.');
  });
  it('guest naming sends only exact lineup identity and the optional name', async () => {
    fetchMock.mockResolvedValueOnce(response(false)).mockResolvedValueOnce(new Response(JSON.stringify({
      automaticEntries: true, totalEntries: 11, leaders: [],
      ownEntry: { ...own, displayName: 'Guest', hasStoredName: true },
    })));
    await act(async () => { root.render(<DailyNineLeaderboard puzzle={signed} signedPrimary deliveryStatus="saved" />); });
    const input = host.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Guest');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new Headers(fetchMock.mock.calls[1]![1]?.headers).get('x-expected-account-id')).toBe('guest');
    expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body))).toEqual({
      action: 'signed_name', puzzleId: signed.id, puzzleDate: signed.puzzleDate,
      puzzleNumber: signed.puzzleNumber, rulesetVersion: 'points-v4', displayName: 'Guest',
    });
    expect(host.querySelector('form')).toBeNull();
  });
});
