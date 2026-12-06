// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ConfirmSeal } from './ConfirmSeal';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

it('only submits the reviewed tuple on confirmation and retries that same tuple after an uncertain response', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const approval = { puzzleDate: '2030-01-01', puzzleId: 'exact', expectedRevision: 4, digest: 'a'.repeat(64) };
  const send = vi.fn().mockRejectedValueOnce(new Error('lost'))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'created', puzzleId: 'wrong' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'existing', puzzleId: 'exact' }) });
  vi.stubGlobal('fetch', send);
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => root.render(<ConfirmSeal approval={approval} />));
    expect(send).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) {
      await act(async () => container.querySelector('button').click());
      const [url, options] = send.mock.calls[i];
      expect(url).toBe('/admin/daily/original-primary/seal');
      expect(options).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'same-origin' });
      expect(JSON.parse(options.body)).toEqual({ action: 'seal', ...approval });
      if (i < 2) expect(container.querySelector('[role=alert]')).not.toBeNull();
    }
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('verified');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
