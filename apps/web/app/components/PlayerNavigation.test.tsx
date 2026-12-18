import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PlayerNavigation } from './PlayerNavigation';

const state = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => state.path }));
(globalThis as Record<string, unknown>).React = React;

describe('Shared player navigation', () => {
  const render = (chooserAvailable = false, archiveAvailable = false, createAvailable = false) =>
    renderToStaticMarkup(<PlayerNavigation {...{ chooserAvailable, archiveAvailable, createAvailable }} />);

  it('preserves gated destinations and does not link to unavailable creation', () => {
    state.path = '/';
    const off = render();
    expect(off).toContain('href="/" aria-current="location">Today');
    expect(off).toContain('href="/archive">Archive');
    expect(off).not.toContain('href="/create"');
    const on = render(true, true, true);
    expect(on).not.toContain('>Today</a>');
    expect(on).toContain('href="/" aria-label="Initial Baseball home">IB</a>');
    expect(on).toContain('href="/archive">Discover More Lineups');
    expect(on).toContain('href="/create">Create');
  });

  it('does not mislabel a dated edition as necessarily today', () => {
    state.path = '/daily/editions/daily-ed-v1-example';
    expect(render(true, true)).not.toContain('aria-current');
    state.path = '/archive/original/example';
    expect(render(true, true)).toContain('href="/archive" aria-current="location">Discover More Lineups');
  });

  it('does not introduce navigation into admin, auth or private challenge surfaces', () => {
    for (const path of ['/admin/daily/editions','/admin/auth','/auth/callback','/custom/example']) {
      state.path = path;
      expect(render(true, true, true)).toBe('');
    }
  });
});
