// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { usePlayerSearch } from '../usePlayerSearch';
import { CustomLineupSlotPicker } from '../admin/custom-nine/CustomLineupSlotPicker';
import { ResultsDropdown } from './ResultsDropdown';

function Search({ query, lineup }: { query: string; lineup: boolean }) {
  const lookup = usePlayerSearch(query, lineup ? 'lineup' : 'guess');
  return <ResultsDropdown results={lookup.results} visible={lookup.enabled}
    busy={lookup.busy} retry={lookup.error ? lookup.retry : null}
    selectedPlayerId={null} onSelect={() => {}} />;
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it.each([false, true])('handles pending, stale, failed and empty lookup (lineup=%s)', async lineup => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  const host = document.createElement('div');
  const root = createRoot(host);
  const render = (query: string) => act(async () => { root.render(<Search query={query} lineup={lineup}/>); });
  const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const delay = lineup ? 80 : 120;
  let resolveOld!: (r: Response) => void;
  const stale = new Promise<Response>(resolve => { resolveOld = resolve; });
  const results = Array.from({length:10}, (_, n) => ({playerId:String(n),displayName:'Player '+n}));
  const fetcher = vi.fn().mockReturnValueOnce(stale)
    .mockResolvedValueOnce(new Response(null, {status:503}))
    .mockResolvedValueOnce(Response.json({results:[]}))
    .mockResolvedValueOnce(Response.json({results}))
    .mockResolvedValueOnce(Response.json({results:[null]}))
    .mockReturnValueOnce(new Promise(() => {}));
  vi.stubGlobal('fetch', fetcher);
  try {
    await render('a');
    if (lineup) { await tick(120); expect(host.textContent).toBe(''); }
    await render('ab');
    await tick(delay - 1);
    expect(fetcher).not.toHaveBeenCalled();
    expect(host.textContent).toBe('Searching…');
    await tick(1);
    expect(fetcher.mock.calls[0]![0]).toBe('/api/players/search?' + (lineup ? 'context=lineup&' : '') + 'q=ab');
    await render('abc');
    expect(fetcher.mock.calls[0]![1].signal.aborted).toBe(true);
    await tick(delay);
    expect(host.textContent).toContain('unavailable');
    expect(host.textContent).not.toContain('No matching');
    await act(async () => { resolveOld(Response.json({results})); });
    expect(host.textContent).toContain('Retry search');
    await act(async () => { host.querySelector('button')!.click(); });
    expect(host.textContent).toBe('Searching…');
    await tick(delay);
    expect(host.textContent).toBe('No matching players');
    await render('abcd');
    await tick(delay);
    expect(host.querySelectorAll('li')).toHaveLength(lineup ? 10 : 5);
    await render('abcde');
    expect(host.querySelectorAll('li')).toHaveLength(0);
    await tick(delay);
    expect(host.textContent).toContain('Retry search');
    await render('abcdef');
    await tick(delay + 10000);
    expect(host.textContent).toContain('Retry search');
    expect(fetcher.mock.calls[5]![1].signal.aborted).toBe(true);
    await render('');
    expect(host.textContent).toBe('');
    expect(fetcher).toHaveBeenCalledTimes(6);
  } finally {
    await act(async () => { root.unmount(); });
  }
});

it('recovers the lineup picker without changing the selected slots', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  const fetcher=vi.fn().mockResolvedValueOnce(Response.json({results: {}}))
    .mockResolvedValueOnce(Response.json({results: []}));
  vi.stubGlobal('fetch',fetcher);
  const host=document.createElement('div');
  const root=createRoot(host);
  const setSlots=vi.fn();
  try {
    await act(async()=>{root.render(<CustomLineupSlotPicker slots={[null,null,null]} editable searchFirst setSlots={setSlots}/>);});
    const input=host.querySelector('input[type="search"]')!;
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'test');
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    expect(host.textContent).toContain('Searching…');
    await act(async()=>{await vi.advanceTimersByTimeAsync(80);});
    expect(host.textContent).toContain('Player search unavailable');
    expect(host.textContent).not.toContain('No matching players');
    const retry=Array.from(host.querySelectorAll('button')).find(b=>b.textContent==='Retry search');
    await act(async()=>{retry!.click();});
    await act(async()=>{await vi.advanceTimersByTimeAsync(80);});
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain('No matching players');
    expect(setSlots).not.toHaveBeenCalled();
  } finally {
    await act(async()=>{root.unmount();});
  }
});
