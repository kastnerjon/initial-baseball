import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PlayerNavigation } from './PlayerNavigation';

const state = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => state.path }));
(globalThis as Record<string, unknown>).React = React;

describe('Shared player navigation', () => {
  const render = (chooserAvailable = false, archiveAvailable = false, createAvailable = false, accountAvailable = false, customAvailable = false) =>
    renderToStaticMarkup(<PlayerNavigation {...{ chooserAvailable, archiveAvailable, createAvailable, accountAvailable, customAvailable }} />);

  it('preserves gated destinations and does not link to unavailable creation', () => {
    state.path = '/';
    const off = render();
    expect(off).toContain('href="/" aria-current="location">Today');
    expect(off).toContain('href="/archive">Archive');
    expect(off).not.toContain('href="/create"');
    const on = render(true, true, true);
    expect(on).not.toContain('>Today</a>');
    expect(on).toContain('href="/" aria-label="Initial Baseball home">IB</a>');
    expect(on).toContain('href="/archive">Discover');
    expect(on).toContain('href="/create">Create');
  });

  it('does not mislabel a dated edition as necessarily today', () => {
    state.path = '/daily/editions/daily-ed-v1-example';
    expect(render(true, true)).not.toContain('aria-current');
    state.path = '/archive/original/example';
    expect(render(true, true)).toContain('href="/archive" aria-current="location">Discover');
  });

  it('keeps admin, callback and invalid Custom paths outside player navigation', () => {
    for (const path of ['/admin/daily/editions','/admin/auth','/auth/callback','/custom/example']) {
      state.path = path;
      expect(render(true, true, true, true, true)).toBe('');
    }
  });
  it('uses the account hub only when auth is configured; retains local results fallback', () => {
    state.path = '/';
    expect(render()).toContain('href="/results">My Account');
    expect(render(true, true, true, true)).toContain('href="/account">My Account');
    for (const path of ['/account', '/account/creations']) {
      state.path = path;
      expect(render(true, true, false, true)).toContain('href="/account" aria-current="' + (path === '/account' ? 'page' : 'location') + '">My Account');
      expect(render(true, true, false, false)).toBe('');
    }
    state.path = '/results';
    expect(render()).toContain('href="/results" aria-current="page">My Account');
    expect(render(true, true, false, true)).toContain('href="/account" aria-current="location">My Account');
  });

  it('shows shared navigation on exact Custom gameplay URLs independent of issuance', () => {
    state.path = '/custom/custom-lineup-v2-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
    expect(render(true, true, true, true, false)).toBe('');
    const markup = render(true, true, false, true, true);
    expect(markup).toContain('href="/account">My Account');
    expect(markup).toContain('href="/archive">Discover');
    expect(markup).not.toContain('href="/create"');
    expect(render(true, true, true, true, true)).toContain('href="/create">Create');
  });
});
