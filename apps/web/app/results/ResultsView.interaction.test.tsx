// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ResultsList } from './ResultsView';
import type { BrowserCompletedGame } from '../browserCompletedGameHistory';

it('filters all device pages, resets pagination, and reads only public creator names for custom results', async () => {
  const customId = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174099';
  const games: BrowserCompletedGame[] = Array.from({ length: 17 }, (_, i) => ({
    key: 'private-' + i, puzzleId: 'daily-' + i, puzzleDate: '2026-10-01', puzzleNumber: i + 1,
    mode: 'Daily', rulesetVersion: 'points-v4', submissionStatus: 'pending',
    score: i, maximum: 36, totalAtBats: 9, atBats: [],
  }));
  games.push({ ...games[0]!, key: 'private-custom', puzzleId: customId, mode: 'Custom',
    customTitle: 'More Mets LHP', puzzleNumber: null, puzzleDate: '2026-09-30' });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ [customId]: 'Yoni' }) });
  vi.stubGlobal('fetch', fetch);
  const host = document.createElement('div');
  const root = createRoot(host);
  try {
    await act(async () => root.render(<ResultsList history={{ status: 'ready', games, unreadableRecords: 0 }}/>));
    expect(host.querySelectorAll('.games-completed-row')).toHaveLength(15);
    await act(async () => host.querySelectorAll<HTMLButtonElement>('nav button')[1]!.click());
    expect(host.textContent).toContain('16–18 of 18');
    const input = host.querySelector('input')!;
    async function search(term: string) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, term);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    await search('Yoni');
    expect(host.querySelectorAll('.games-completed-row')).toHaveLength(1);
    expect(host.textContent).toContain('More Mets LHP');
    await search('No such title');
    expect(host.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(host.textContent).toContain('No matching games');
    await act(async () => host.querySelector<HTMLButtonElement>('.games-search button')!.click());
    expect(host.textContent).toContain('1–15 of 18');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/custom-lineup/creators',
      expect.objectContaining({ body: JSON.stringify([customId]), credentials: 'omit' }));
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
