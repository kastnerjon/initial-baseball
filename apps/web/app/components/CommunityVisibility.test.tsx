// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CommunityChoice, CommunityVisibility, useCommunityByline } from './CommunityVisibility';

const puzzleId = 'custom-lineup-v2-11111111-1111-4111-8111-111111111111';
const preview = { state: 'unlisted', title: 'Mets lefties', creator: 'Ace', revision: 0 };
const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;
async function open(...responses: Response[]) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const bodies: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url, {body}) => {
    expect(url).toBe('/api/community');
    bodies.push(JSON.parse(body));
    return responses.shift();
  }));
  root = createRoot(host);
  const onManage = vi.fn();
  await act(async () => root.render(<CommunityVisibility puzzleId={puzzleId} onManage={onManage} />));
  expect(onManage).not.toHaveBeenCalled();
  expect(bodies).toEqual([]);
  await click('Community listing');
  expect(onManage).toHaveBeenCalledOnce();
  return bodies;
}
async function click(label: string) {
  const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes(label));
  await act(async () => button!.click());
}
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

it('requires explicit consent to the exact public title and username and can withdraw', async () => {
  const bodies = await open(Response.json(preview), Response.json({ ...preview, state: 'public', revision: 1 }),
    Response.json({ ...preview, revision: 2 }));
  expect(host.textContent).toContain('Mets lefties by Ace');
  expect(bodies).toEqual([{ puzzleId, action: 'status' }]);
  await click('Publish now');
  expect(host.textContent).toContain('Public in Discover');
  expect(bodies[1]).toEqual({ puzzleId, action: 'publish', title: preview.title, creator: 'Ace', revision: 0 });
  await click('Unlist');
  expect(bodies[2]).toEqual({ puzzleId, action: 'unlist', revision: 1 });
  expect(host.textContent).toContain('Unlisted');
});

it('only publishes a legacy submission after fresh consent', async () => {
  const bodies = await open(Response.json({ ...preview, state: 'pending', revision: 3 }),
    Response.json({ ...preview, state: 'public', revision: 4 }));
  expect(bodies).toHaveLength(1);
  expect(host.textContent).toContain('Withdraw submission');
  await click('Publish now');
  expect(bodies[1]).toEqual({ puzzleId, action: 'publish', title: preview.title, creator: 'Ace', revision: 3 });
  expect(host.textContent).toContain('Public in Discover');
});

it('respects admin removal during a stale owner session', async () => {
  await open(Response.json(preview), Response.json({ error: 'blocked' }, { status: 403 }));
  await click('Publish now');
  expect(host.textContent).toContain('Removed from Discover');
  expect(host.textContent).not.toContain('Publish now');
});

it('discards stale consent after a conflict and offers the new name for review', async () => {
  const bodies = await open(Response.json({ ...preview, state: 'public', revision: 4 }),
    new Response(null, { status: 409 }), Response.json({ ...preview, state: 'changed', creator: 'Lefty', revision: 5 }));
  await click('Unlist');
  expect(host.textContent).toContain('listing changed');
  expect(host.textContent).not.toContain('Public in Discover');
  await click('Check status');
  expect(bodies[2]).toEqual({ puzzleId, action: 'status' });
  expect(host.textContent).toContain('Mets lefties by Lefty');
  expect(host.textContent).toContain('Publish now');
});

it.each([{ ...preview, state: 'hidden' }, { ...preview, creator: null }])(
  'blocks publication when hidden or missing a name', async value => {
    await open(Response.json(value));
    expect(host.querySelectorAll('button')).toHaveLength(1);
  });

it('requires a status check after losing the acknowledgement, never blindly resubmits', async () => {
  const bodies = await open(Response.json(preview), new Response(null, { status: 503 }),
    Response.json({ ...preview, state: 'public', revision: 2 }));
  await click('Publish now');
  expect(host.textContent).toContain('Couldn’t confirm');
  expect(host.textContent).not.toContain('Publish now');
  await click('Check status');
  expect(bodies[2]).toEqual({ puzzleId, action: 'status' });
  expect(host.textContent).toContain('Public in Discover');
});

it.each(['Ace@Home', '<Ace>', 'Ace'])('previews only Community-eligible names (%s)', async alias => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ alias, showAnonymous: false })));
  function Editor() {
    const byline = useCommunityByline('owner', true);
    return <CommunityChoice byline={byline} publicListing={true} setPublicListing={() => {}} disabled={false} />;
  }
  root = createRoot(host);
  await act(async () => root.render(<Editor />));
  if (alias === 'Ace') {
    expect(host.textContent).toContain('Ace');
    expect(host.querySelectorAll('select')).toHaveLength(1);
  } else {
    expect(host.querySelectorAll('select')).toHaveLength(0);
    expect(host.textContent).toContain('Unlisted');
  }
});
