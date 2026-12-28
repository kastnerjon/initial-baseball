// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { listDurableGuestDrafts, saveDurableGuestDraft } from '../../accountCustomDraftBrowser';
import { OtherBrowserDrafts } from './OtherBrowserDrafts';

it('keeps the current draft, allows cancellation and retries a locked browser copy', async () => {
  const current = '123e4567-e89b-42d3-a456-426614174000';
  const other = '123e4567-e89b-42d3-a456-426614174001';
  const host = document.createElement('div');
  const root = createRoot(host);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  try {
    saveDurableGuestDraft(current, {title:'Current',slots:[null,null,null],strikeLimit:3}, false);
    saveDurableGuestDraft(other, {title:'Visitor',slots:[null,null,null],strikeLimit:3}, false);
    const request = vi.fn(async (_key: string, _options: unknown, callback: (lock: object|null) => void) => callback(null));
    vi.stubGlobal('navigator', {locks:{request}});
    await act(async () => { root.render(<OtherBrowserDrafts currentId={current}/>); });
    expect(host.textContent).not.toContain('Current');
    const click = () => act(async () => { host.querySelector('button')!.click(); });
    await click();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Visitor'));
    expect(request).not.toHaveBeenCalled();
    expect(listDurableGuestDrafts()).toHaveLength(2);
    await click();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('other editing tab');
    expect(listDurableGuestDrafts()).toHaveLength(2);
    request.mockImplementationOnce(async (_key, _options, callback) => callback({}));
    await click();
    expect(listDurableGuestDrafts()).toEqual([{id:current,title:'Current'}]);
    expect(host.querySelector('details')).toBeNull();
  } finally {
    await act(async () => { root.unmount(); });
    localStorage.clear();
    sessionStorage.clear();
    confirm.mockRestore();
    vi.unstubAllGlobals();
  }
});
