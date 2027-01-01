import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PlayerNavigation } from './PlayerNavigation';

const state = vi.hoisted(() => ({ path: '/' }));
vi.mock('next/navigation', () => ({ usePathname: () => state.path }));
(globalThis as Record<string, unknown>).React = React;

describe('Shared player navigation', () => {
  const render = (chooserAvailable = false, archiveAvailable = false, createAvailable = false, accountOrigin: string | null = null, customAvailable = false) =>
    renderToStaticMarkup(<PlayerNavigation {...{ chooserAvailable, archiveAvailable, createAvailable, accountOrigin, customAvailable }} />);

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

  it('keeps navigation on enabled dated primary games without marking them as today', () => {
    state.path = '/daily/main/2026-12-27';
    expect(render()).toBe('');
    expect(render(false, true, true)).toContain('>Discover</a>');
    expect(render(true)).not.toContain('aria-current');
    state.path += '/extra';
    expect(render(true, true)).toBe('');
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
      expect(render(true, true, true, 'https://game.example', true)).toBe('');
    }
  });
  it('retains the local results destination in the server snapshot until origin is known', () => {
    state.path = '/';
    expect(render()).toContain('href="/results">My Account');
    expect(render(true, true, true, 'https://game.example')).toContain('href="/results">My Account');
    state.path = '/results';
    expect(render(true, true, false, 'https://game.example')).toContain('href="/results" aria-current="page">My Account');
  });

  it('shows shared navigation on exact Custom gameplay URLs independent of issuance', () => {
    state.path = '/custom/custom-lineup-v2-907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
    expect(render(true, true, true, null, false)).toBe('');
    const markup = render(true, true, false, null, true);
    expect(markup).toContain('href="/results">My Account');
    expect(markup).toContain('href="/archive">Discover');
    expect(markup).not.toContain('href="/create"');
    expect(render(true, true, true, null, true)).toContain('href="/create">Create');
  });
});

it('keeps IB as the today link with three destinations in the combined library', () => {
  for (const path of ['/', '/create', '/archive', '/results','/daily/editions/fixture']) {
    state.path = path;
    const html = renderToStaticMarkup(<PlayerNavigation compact chooserAvailable archiveAvailable createAvailable featuredAvailable />);
    expect(html.match(/<a /g)).toHaveLength(4);
    expect(html).toContain('href="/" aria-label="Initial Baseball, today’s Daily Nine"');
    for (const label of ['Discover','Create','Account']) expect(html).toContain('>'+label+'</a>');
    expect(html).not.toContain('dropdown');
    expect(html).toContain('daily-navigation-help');
  }
});

it('keeps Discover selected on an original replay when compact Today is unavailable', () => {
  state.path = '/archive/original/2027-01-04/daily-2027-01-04-editorial-12345678';
  const html = renderToStaticMarkup(<PlayerNavigation compact chooserAvailable={false} archiveAvailable createAvailable />);
  expect(html).not.toContain('today-trigger');
  expect(html).toContain('href="/archive" aria-current="location">Discover');
});
