import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('../../../serverCreatorAccountAuth', () => ({
  creatorAuthConfiguration: vi.fn(() => ({ origin: 'https://example.test', supabaseUrl: 'https://qa.supabase.co', key: 'public-test' })),
  creatorAuthClient: vi.fn(() => ({ client: { auth: {} }, finish: (response: unknown) => response })),
  verifiedCreatorAccount: vi.fn(),
}));
vi.mock('../../../serverSupabaseClient',()=>({createServerSupabaseClient:vi.fn(()=>({}))}));
vi.mock('../../../serverAccountCustomDrafts',async importOriginal=>({...await importOriginal<typeof import('../../../serverAccountCustomDrafts')>(),readAccountCustomDraft:vi.fn()}));
vi.mock('../../../serverCustomLineupCreationBudget', () => ({
  reservePublicCustomLineupCreation: vi.fn(),
}));
vi.mock('../../../serverCustomLineupV2Creation', () => {
  class ServerCustomLineupV2CreationError extends Error {
    constructor(readonly kind: string) { super('private-hint-do-not-leak'); }
  }
  return { createServerCustomLineupV2CreationService: vi.fn(), ServerCustomLineupV2CreationError };
});
vi.mock('../../../serverCustomLineupV2GameplayHttp', () => ({
  isCustomLineupV2GameplayTransportEnabled: (env: Record<string, string | undefined>) =>
    env.CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED === 'true',
}));

import { POST } from './route';
import { readAccountCustomDraft } from '../../../serverAccountCustomDrafts';
import { creatorAuthClient, creatorAuthConfiguration, verifiedCreatorAccount } from '../../../serverCreatorAccountAuth';
import { reservePublicCustomLineupCreation } from '../../../serverCustomLineupCreationBudget';
import {
  createServerCustomLineupV2CreationService,
  ServerCustomLineupV2CreationError,
} from '../../../serverCustomLineupV2Creation';

const BASE_URL = 'https://example.test/api/custom-lineup/create';
const ID = 'custom-lineup-v2-123e4567-e89b-42d3-a456-426614174000';
const issue = vi.fn();
const ACCOUNT = '123e4567-e89b-42d3-a456-426614174099';
const reserve = vi.mocked(reservePublicCustomLineupCreation);

beforeEach(() => {
  vi.stubEnv('CREATOR_AUTH_ENABLED', 'true');
  vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', 'true');
  vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED', 'true');
  vi.stubEnv('DAILY_PROGRESSION_SECRET', 'private-test-progression-secret-long-enough');
  issue.mockReset();
  issue.mockResolvedValue({ puzzleId: ID });
  vi.mocked(verifiedCreatorAccount).mockReset();
  vi.mocked(verifiedCreatorAccount).mockResolvedValue({ id: ACCOUNT });
  vi.mocked(creatorAuthConfiguration).mockReset();
  vi.mocked(creatorAuthConfiguration).mockReturnValue({ origin: 'https://example.test', supabaseUrl: 'https://qa.supabase.co', key: 'public-test' });
  reserve.mockReset();
  reserve.mockResolvedValue({ allowed: true });
  vi.mocked(createServerCustomLineupV2CreationService).mockReturnValue({ issueAnonymous: issue, issue: vi.fn(), issueForAccount: issue });
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

function request(ids: string[] = ['ibp_00000000000000000001','ibp_00000000000000000002','ibp_00000000000000000003'], headers: Record<string, string> = {}, url = BASE_URL) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { origin: new URL(url).origin, 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ canonicalPlayerIds: ids, title: '1998 Yankees Legends' }),
  });
}

describe('default-disabled, account-gated Custom v2 creation', () => {
  it('accepts four distinct ordered hint types, rejecting invalid recipes before quota', async () => {
    const canonicalPlayerIds = ['ibp_00000000000000000001', 'ibp_00000000000000000002', 'ibp_00000000000000000003'];
    const hintTypes = ['debut_year', 'teams', 'position', 'stats'];
    const title = 'Valid title';
    for (const options of [
      { hintTypes: null }, { hintTypes: hintTypes.slice(1) },
      { hintTypes: [...hintTypes, 'main_decade'] }, { hintTypes: ['teams', ...hintTypes.slice(1)] },
      { hintTypes: ['unsupported', ...hintTypes.slice(1)] }, { hintTypes, hintOrder: 'standard' },
    ]) {
      const response = await POST(new NextRequest(request(), {
        body: JSON.stringify({ canonicalPlayerIds, title, ...options }),
      }));
      expect(response.status).toBe(400);
    }
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
    const issued = await POST(new NextRequest(request(), {
      body: JSON.stringify({ canonicalPlayerIds, title, hintTypes }),
    }));
    expect(issued.status).toBe(201);
    expect(await issued.json()).toEqual({ puzzleId: ID });
    expect(issue).toHaveBeenCalledWith({ canonicalPlayerIds, hintTypes }, title, ACCOUNT);
  });

  it('keeps optional strike-limit HTTP input closed by default before quota reservation', async () => {
    vi.stubEnv('CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED', '');
    const ids = ['ibp_00000000000000000001','ibp_00000000000000000002','ibp_00000000000000000003'];
    for (const strikeLimit of [1, 2, 3]) {
      const original = request(ids);
      const response = await POST(new NextRequest(original, {
        body: JSON.stringify({ canonicalPlayerIds: ids, title: 'Valid title', strikeLimit }),
      }));
      expect(response.status).toBe(400);
    }
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
  });

  it.each([1, 2, 3] as const)('passes vetted issued cap %i to verified owner service only', async strikeLimit => {
    vi.stubEnv('CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED', 'true');
    const ids = ['ibp_00000000000000000001','ibp_00000000000000000002','ibp_00000000000000000003'];
    const original = request(ids);
    const response = await POST(new NextRequest(original, {
      body: JSON.stringify({ canonicalPlayerIds: ids, title: 'Valid title', strikeLimit }),
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ puzzleId: ID });
    expect(issue).toHaveBeenCalledWith({ canonicalPlayerIds: ids, strikeLimit },
      'Valid title', ACCOUNT);
    expect(reserve).toHaveBeenCalledOnce();
  });

  it('rejects malformed or extra cap inputs before budget even with readiness enabled', async () => {
    vi.stubEnv('CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED', 'true');
    const ids = ['ibp_00000000000000000001','ibp_00000000000000000002','ibp_00000000000000000003'];
    for (const strikeLimit of [null, 0, 4, -1, 1.5, '2', false, [], {}]) {
      const original = request(ids);
      const result = await POST(new NextRequest(original, {
        body: JSON.stringify({ canonicalPlayerIds: ids, title: 'Valid title', strikeLimit }),
      }));
      expect(result.status).toBe(400);
      expect(await result.json()).toEqual({ error: 'invalid_selection' });
    }
    const response = await POST(new NextRequest(request(ids), {
      body: JSON.stringify({ canonicalPlayerIds: ids, title: 'Valid title', strikeLimit: 2,
        creatorAccountId: ACCOUNT }),
    }));
    expect(response.status).toBe(400);
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
  });
  it('remains closed unless both issuance and gameplay gates are enabled', async () => {
    vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', '');
    expect((await POST(request())).status).toBe(404);
    vi.stubEnv('CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED', 'true');
    vi.stubEnv('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED', '');
    expect((await POST(request())).status).toBe(404);
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
  });

  it('refuses disabled or misconfigured auth and does not reserve or issue', async () => {
    vi.stubEnv('CREATOR_AUTH_ENABLED', 'false');
    // Even if this test's configuration mock is present, the route must use a
    // separately disabled auth configuration to prevent anonymous fallback.
    vi.mocked(creatorAuthConfiguration).mockReturnValueOnce(null);
    expect((await POST(request())).status).toBe(404);
    vi.stubEnv('CREATOR_AUTH_ENABLED', 'true');
    vi.mocked(creatorAuthConfiguration).mockReturnValueOnce(null);
    expect((await POST(request())).status).toBe(404);
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated sessions before body parsing or quota reservation', async () => {
    vi.mocked(verifiedCreatorAccount).mockResolvedValueOnce(null);
    const response = await POST(request());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'authentication_required' });
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
    expect(response.headers.has('set-cookie')).toBe(false);
  });

  it('rejects stale guest and other-account legacy submissions before quota or issuance',async()=>{
    for(const expected of ['guest','other-account']){
      const response=await POST(request(undefined,{'x-expected-account-id':expected}));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({error:'account_changed'});
    }
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
  });
  it('rejects caller-supplied creator IDs instead of authorizing from JSON', async () => {
    const response = await POST(new NextRequest(request(), {
      body: JSON.stringify({ canonicalPlayerIds: ['ibp_00000000000000000001','ibp_00000000000000000002','ibp_00000000000000000003'],
        title: 'My challenge', creatorAccountId: ACCOUNT }),
    }));
    expect(response.status).toBe(400);
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
  });

  it('issues 3–9 verified-account selections only after quota admission, never returning answers', async () => {
    for (let length = 3; length <= 9; length++) {
      const ids = Array.from({ length }, (_, i) => 'ibp_' + String(i + 1).padStart(20, '0'));
      const response = await POST(request(ids));
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ puzzleId: ID });
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(JSON.stringify([...response.headers])).not.toContain(ACCOUNT);
      expect(response.headers.get('set-cookie')).toContain('HttpOnly; SameSite=Strict; Secure');
      expect(response.headers.get('set-cookie')).toContain('ib-custom-lineup-creator-v2-');
      expect(issue).toHaveBeenLastCalledWith({ canonicalPlayerIds: ids }, '1998 Yankees Legends', ACCOUNT);
    }
    expect(reserve).toHaveBeenCalledTimes(7);
    expect(issue).toHaveBeenCalledTimes(7);
  });

  it('keeps the creator marker when Auth rebuilds refreshed session cookies', async () => {
    // In production the Auth adapter may reconstruct Set-Cookie during a refresh.
    // The creator-exclusion cookie must be appended to the finalized response.
    vi.mocked(creatorAuthClient).mockReturnValueOnce({
      client: { auth: {} },
      finish: (response: NextResponse) => {
        response.headers.delete('set-cookie');
        response.cookies.set('sb-refreshed-session', 'opaque-test-token', {
          httpOnly: true, secure: true, sameSite: 'lax', path: '/',
        });
        return response;
      },
    } as ReturnType<typeof creatorAuthClient>);
    const response = await POST(request());
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ puzzleId: ID });
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('sb-refreshed-session=opaque-test-token');
    expect(cookie).toContain('ib-custom-lineup-creator-v2-');
    expect(cookie).not.toContain(ACCOUNT);
  });

  it('never reserves for cross-origin or malformed media/body requests', async () => {
    expect((await POST(request(undefined, { origin: 'https://attacker.test' }))).status).toBe(403);
    expect((await POST(request(undefined, { origin: '' }))).status).toBe(403);
    expect((await POST(request(undefined, { 'content-type': 'text/plain' }))).status).toBe(400);
    expect((await POST(request(undefined, {}, BASE_URL + '?override=1'))).status).toBe(400);
    const tooLarge = request();
    const huge = new NextRequest(tooLarge, { body: JSON.stringify({ canonicalPlayerIds: ['x'.repeat(5000)] }) });
    expect((await POST(huge)).status).toBe(413);
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
  });

  it('requires a bounded name and rejects invalid public payloads before quota', async () => {
    for (const payload of [
      { canonicalPlayerIds: ['ibp_00000000000000000001','ibp_00000000000000000002','ibp_00000000000000000003'] },
      { canonicalPlayerIds: [], title: '' },
      { canonicalPlayerIds: [], title: 'x' },
      { canonicalPlayerIds: [], title: '<script>' },
      { canonicalPlayerIds: [], title: '\uFE0F\uFE0F\uFE0F' },
      { canonicalPlayerIds: [], title: 'Valid', publish: true },
      { canonicalPlayerIds: [], title: 'x'.repeat(61) },
    ]) {
      const original = request();
      const response = await POST(new NextRequest(original, { body: JSON.stringify(payload) }));
      expect(response.status).toBe(400);
    }
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
  });

  it('rejects malformed, duplicate and out-of-range selections without reserving quota', async () => {
    const id = 'ibp_00000000000000000001';
    const cases: unknown[] = [
      [], Array(11).fill(id), [id, id], [''], [' '], ['leading '],
      [4], [null], [id, 4], 'not-an-array', null, {}, [id.repeat(15)],
    ];
    for (const canonicalPlayerIds of cases) {
      const response = await POST(new NextRequest(request(), {
        body: JSON.stringify({ canonicalPlayerIds, title: 'A valid lineup title' }),
      }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'invalid_selection' });
      expect(response.headers.has('set-cookie')).toBe(false);
    }
    expect(reserve).not.toHaveBeenCalled();
    expect(issue).not.toHaveBeenCalled();
  });

  it('normalizes a whitespace-heavy name and submits only the title to private issuer', async () => {
    const original = request();
    const response = await POST(new NextRequest(original, {
      body: JSON.stringify({ canonicalPlayerIds: ['ibp_00000000000000000001','ibp_00000000000000000002','ibp_00000000000000000003'], title: '  The   Big Red  Machine ' }),
    }));
    expect(response.status).toBe(201);
    expect(issue).toHaveBeenCalledWith({
      canonicalPlayerIds: ['ibp_00000000000000000001','ibp_00000000000000000002','ibp_00000000000000000003'],
    }, 'The Big Red Machine', ACCOUNT);
  });

  it('returns 429 with retry-after and does not issue on a denied reservation', async () => {
    reserve.mockResolvedValueOnce({ allowed: false, retryAfterSeconds: 199 });
    const response = await POST(request());
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('199');
    expect(await response.json()).toEqual({ error: 'creation_limit_reached' });
    expect(response.headers.has('set-cookie')).toBe(false);
    expect(issue).not.toHaveBeenCalled();
  });

  it('fails closed for budget provider errors or missing signing configuration', async () => {
    reserve.mockRejectedValueOnce(new Error('secret DB stacktrace'));
    const result = await POST(request());
    expect(result.status).toBe(503);
    expect(await result.json()).toEqual({ error: 'creation_unavailable' });
    expect(issue).not.toHaveBeenCalled();
    vi.stubEnv('DAILY_PROGRESSION_SECRET', 'short');
    expect((await POST(request())).status).toBe(503);
    expect(reserve).toHaveBeenCalledOnce();
  });

  it('logs only sanitized stage/status for unexpected create failures, never secrets', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vi.stubEnv('DAILY_PROGRESSION_SECRET', 'short');
      const missingSigning = await POST(request());
      expect(missingSigning.status).toBe(503);
      expect(reserve).not.toHaveBeenCalled();

      vi.stubEnv('DAILY_PROGRESSION_SECRET', 'private-test-progression-secret-long-enough');
      reserve.mockRejectedValueOnce(new Error('private budget HMAC, stack, IP, key'));
      const unavailableBudget = await POST(request());
      expect(unavailableBudget.status).toBe(503);
      expect(issue).not.toHaveBeenCalled();

      issue.mockRejectedValueOnce(new Error('private owner capability and secret player clue'));
      const unavailableIssuance = await POST(request());
      expect(unavailableIssuance.status).toBe(503);

      expect(log).toHaveBeenCalledTimes(3);
      expect(log.mock.calls.map(([entry]) => JSON.parse(String(entry)))).toEqual([
        { event: 'custom_lineup_creation_unavailable', stage: 'signing', status: 503 },
        { event: 'custom_lineup_creation_unavailable', stage: 'budget', status: 503 },
        { event: 'custom_lineup_creation_unavailable', stage: 'issuance', status: 503 },
      ]);
      const observed = JSON.stringify(log.mock.calls);
      expect(observed).not.toMatch(/private budget|private owner|secret player|HMAC|stack|clue|ip|key/i);
      expect(await unavailableIssuance.json()).toEqual({ error: 'creation_unavailable' });
    } finally {
      log.mockRestore();
    }
  });

  it('maps only approved issuance error codes without revealing hints', async () => {
    for (const [kind, status] of [
      ['invalid_selection', 400], ['unsupported_players', 422], ['immutable_conflict', 409],
    ] as const) {
      issue.mockRejectedValueOnce(new ServerCustomLineupV2CreationError(kind));
      const result = await POST(request());
      expect(result.status).toBe(status);
      expect(await result.json()).toEqual({ error: kind });
    }
  });
});

it.each([1,2,10])('rejects %i players before consuming account creation quota', async length => {
  const response = await POST(request(Array.from({length}, (_,i) => 'ibp_' + String(i+1).padStart(20,'0'))));
  expect(response.status).toBe(400);
  expect(reserve).not.toHaveBeenCalled();
  expect(issue).not.toHaveBeenCalled();
});

it('issues exact stored draft recipe and returns the same receipt before quota on retry',async()=>{
  vi.stubEnv('CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED','true');
  const id=ID.slice('custom-lineup-v2-'.length);
  const ids=['ibp_00000000000000000001','ibp_00000000000000000002','ibp_00000000000000000003'];
  const draft={kind:'saved' as const,id,revision:2,updatedAt:'2026-12-23T20:00:00Z',
    payload:{title:'Mets draft',strikeLimit:3 as const,slots:ids.map(playerId=>({playerId,displayName:'Player',label:'Player'}))}};
  const draftRequest=(revision=2,scope=ACCOUNT)=>new NextRequest(BASE_URL,{method:'POST',headers:{origin:new URL(BASE_URL).origin,'content-type':'application/json','x-expected-account-id':scope},body:JSON.stringify({draftId:id,draftRevision:revision})});
  expect((await POST(draftRequest(2,'other'))).status).toBe(409);
  vi.mocked(readAccountCustomDraft).mockResolvedValueOnce(draft);
  expect((await POST(draftRequest(1))).status).toBe(409);
  expect(reserve).not.toHaveBeenCalled();
  vi.mocked(readAccountCustomDraft).mockResolvedValueOnce(draft);
  expect(await (await POST(draftRequest())).json()).toEqual({puzzleId:ID});
  expect(issue).toHaveBeenCalledWith({canonicalPlayerIds:ids},'Mets draft',ACCOUNT,draft);
  expect(reserve).toHaveBeenCalledOnce();
  vi.mocked(readAccountCustomDraft).mockResolvedValueOnce({kind:'issued',puzzleId:ID,revision:2});
  expect(await (await POST(draftRequest())).json()).toEqual({puzzleId:ID});
  vi.mocked(readAccountCustomDraft).mockResolvedValueOnce({kind:'issued',puzzleId:ID,revision:3});
  expect((await POST(draftRequest())).status).toBe(409);
  expect(reserve).toHaveBeenCalledOnce();expect(issue).toHaveBeenCalledOnce();
});

it('submits only a fresh verified draft with public intent, keeping issuance safe on listing failure', async () => {
  vi.stubEnv('CUSTOM_LINEUP_ACCOUNT_DRAFTS_ENABLED', 'true');
  vi.stubEnv('ACCOUNT_PROFILE_ENABLED', 'true');
  vi.stubEnv('COMMUNITY_LINEUPS_ENABLED', 'true');
  const { createServerSupabaseClient } = await import('../../../serverSupabaseClient');
  const id = ID.slice('custom-lineup-v2-'.length);
  const status = { title: 'Mets draft', creator: 'Ace', revision: 0, state: 'unlisted' };
  const abortSignal = vi.fn().mockResolvedValueOnce({ data: status })
    .mockResolvedValueOnce({ data: { ...status, state: 'pending', revision: 1 } });
  const rpc = vi.fn(() => ({ abortSignal }));
  vi.mocked(createServerSupabaseClient).mockReturnValue({ rpc } as unknown as ReturnType<typeof createServerSupabaseClient>);
  const draft = { kind: 'saved' as const, id, revision: 2, updatedAt: '2026-12-23T20:00:00Z',
    payload: { title: status.title, strikeLimit: 3 as const,
      slots: ['1','2','3'].map(k => ({ playerId: 'ibp_' + k.padStart(20,'0'), displayName: 'Player', label: 'Player' })) } };
  const save = (community = 'submit') => POST(new NextRequest(request(), {
    headers: { origin: new URL(BASE_URL).origin, 'content-type': 'application/json', 'x-expected-account-id': ACCOUNT },
    body: JSON.stringify({draftId: id, draftRevision: 2, community}),
  }));
  try {
    expect((await save('approve')).status).toBe(400);
    vi.mocked(readAccountCustomDraft).mockResolvedValueOnce(draft);
    expect(await (await save()).json()).toEqual({puzzleId: ID, community: 'pending'});
    expect(rpc).toHaveBeenLastCalledWith('community_owner_v1', {
      p_puzzle: ID, p_owner: ACCOUNT, p_action: 'submit', p_revision: 0, p_title: status.title, p_creator: 'Ace',
    });
    vi.mocked(readAccountCustomDraft).mockResolvedValueOnce({kind:'issued',puzzleId:ID,revision:2});
    expect(await (await save()).json()).toEqual({puzzleId: ID});
    expect(rpc).toHaveBeenCalledTimes(2);
    for (const data of [{ ...status, creator: null }, { ...status, revision: 2 }, null]) {
      vi.mocked(readAccountCustomDraft).mockResolvedValueOnce(draft);
      abortSignal.mockResolvedValueOnce({data, error: data ? null : 'unavailable'});
      expect(await (await save()).json()).toEqual({puzzleId: ID, community: 'check'});
    }
    vi.stubEnv('COMMUNITY_LINEUPS_ENABLED','false');
    vi.mocked(readAccountCustomDraft).mockResolvedValueOnce(draft);
    expect(await (await save()).json()).toEqual({puzzleId: ID});
    expect(rpc).toHaveBeenCalledTimes(5);
  } finally {
    vi.mocked(createServerSupabaseClient).mockReset();
  }
});
