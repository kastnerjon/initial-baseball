import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));

import CreateLineupPage from './page';

afterEach(() => vi.unstubAllEnvs());

describe('default-off Custom creation screen', () => {
  it('stays unavailable unless both public issuance and v2 gameplay flags are enabled', () => {
    vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', '');
    vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED', 'true');
    expect(() => CreateLineupPage()).toThrow('NEXT_NOT_FOUND');
    vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', 'true');
    vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED', '');
    expect(() => CreateLineupPage()).toThrow('NEXT_NOT_FOUND');
  });

  it('reuses the accessible ordered picker but requires a name and hides admin UI', () => {
    vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', 'true');
    vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED', 'true');
    vi.stubEnv('CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED', '');
    const html = renderToStaticMarkup(<CreateLineupPage />);
    expect(html).toContain('<h1 class="sr-only">Create a Lineup</h1>');
    expect(html).not.toContain('custom-lineup-masthead');
    expect(html).not.toContain('Build a 3–9 player lineup to share with friends.');
    expect(html).not.toContain('class="custom-lineup-step-heading"><span');
    for (let i = 1; i <= 4; i++) expect(html).toContain('>Hint ' + i + '</label>');
    expect(html).not.toContain('Back to Daily Nine');
    expect(html).toContain('Lineup name');
    expect(html).toContain('Choose players');
    expect(html).toContain('Choose hints');
    expect(html).toContain('Name your lineup');
    expect(html).not.toContain('0 of 9');
    expect(html).toContain('aria-label="Batting order"');
    expect(html).not.toContain('<h2>Batting order</h2>');
    expect(html).toContain('aria-label="Find a player"');
    expect((html.match(/type="search"/g) ?? []).length).toBe(1);
    expect(html.indexOf('Number of players')).toBeLessThan(html.indexOf('Batting order'));
    expect(html.indexOf('Hint order')).toBeLessThan(html.indexOf('Lineup name'));
    expect(html.indexOf('Lineup name')).toBeLessThan(html.indexOf('Save &amp; share'));
    expect(html.indexOf('Batting order')).toBeLessThan(html.indexOf('Find a player'));
    expect(html).toContain('data-inline-search="true"');
    expect(html).toContain('Save &amp; share');
    expect(html).toContain('disabled=""');
    expect(html).toContain('No account required');
    expect(html).not.toContain('/admin/daily');
    expect(html).not.toContain('Admin-only staging');
    expect(html).not.toContain('href="/custom/');
    expect(html).not.toContain('Strikes per out');
  });

  it('allows only the dedicated credential-free Vercel preview, never production activation', () => {
    vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', '');
    vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED', '');
    vi.stubEnv('CUSTOM_LINEUP_VISUAL_PREVIEW', 'true');
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'feat/custom-builder-visual');
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(() => CreateLineupPage()).toThrow('NEXT_NOT_FOUND');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'main');
    expect(() => CreateLineupPage()).toThrow('NEXT_NOT_FOUND');
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', 'feat/custom-builder-visual');
    const html = renderToStaticMarkup(<CreateLineupPage />);
    expect(html).toContain('Visual preview only. Saving is disabled.');
    expect(html).toContain('disabled=""');
    vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', 'true');
    expect(() => CreateLineupPage()).toThrow('NEXT_NOT_FOUND');
    vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', '');
    vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED', 'true');
    expect(() => CreateLineupPage()).toThrow('NEXT_NOT_FOUND');
  });

  it.each(['', 'false', 'TRUE', ' true'])(
    'keeps variable strikes invisible for rollout setting %s', flag => {
      vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', 'true');
      vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED', 'true');
      vi.stubEnv('CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED', flag);
      const html = renderToStaticMarkup(<CreateLineupPage />);
      expect(html).not.toContain('Strikes per out');
      expect(html).not.toContain('custom-lineup-strike-limit');
    },
  );

  it('renders the issued-strike selector only when the exact server rollout flag is true', () => {
    vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', 'true');
    vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED', 'true');
    vi.stubEnv('CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED', 'true');
    const html = renderToStaticMarkup(<CreateLineupPage />);
    expect(html).toContain('Strikes per out');
    expect(html).toContain('id="custom-lineup-strike-limit"');
    expect(html).toContain('<option value="1">1 strike</option>');
    expect(html).toContain('<option value="2">2 strikes</option>');
    expect(html).toContain('<option value="3" selected="">3 strikes (default)</option>');
    expect(html).toContain('The same strike limit applies to every at-bat');
    expect(html).not.toContain('canonicalPlayerIds');
    expect(html).not.toContain('creatorAccountId');
  });
});
