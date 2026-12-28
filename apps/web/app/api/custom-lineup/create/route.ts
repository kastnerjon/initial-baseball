import { isCommunityEnabled, parseCommunityCommand } from '../../../serverCommunity';
import { parseCustomLineupTitle } from '@initial-baseball/shared';
import { readCustomLineupHints, usesDefaultCustomLineupHints, validCreationLength } from '../../../customCreationRules';
import { NextRequest, NextResponse } from 'next/server';
import { creatorAuthClient, creatorAuthConfiguration, verifiedCreatorAccount } from '../../../serverCreatorAccountAuth';
import { createCustomLineupSelection } from '@initial-baseball/daily';
import { createCustomLineupV2CreatorBrowserMarker } from '../../../customNineCreatorBrowser';
import { getDailyProgressionSecret } from '../../../dailyProgressionSecret';
import { readDailyResultJsonBody } from '../../../dailyResultRequestBody';
import { accountCustomDraftsEnabled, readAccountCustomDraft } from '../../../serverAccountCustomDrafts';
import { createServerSupabaseClient } from '../../../serverSupabaseClient';
import { isAccountDraftId, isAccountDraftRevision, type SavedAccountDraft } from '../../../accountCustomDraft';
import { reservePublicCustomLineupCreation } from '../../../serverCustomLineupCreationBudget';
import { isCustomLineupV2GameplayTransportEnabled } from '../../../serverCustomLineupV2GameplayHttp';
import {
  createServerCustomLineupV2CreationService,
  ServerCustomLineupV2CreationError,
} from '../../../serverCustomLineupV2Creation';

const HEADERS = { 'cache-control': 'private, no-store' } as const;
const MAX_BODY_BYTES = 4096;

function isPublicCustomLineupCreationEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.CUSTOM_LINEUP_PUBLIC_CREATION_ENABLED === 'true'
    && isCustomLineupV2GameplayTransportEnabled(env);
}

function fail(error: string, status: number): NextResponse {
  return NextResponse.json({ error }, { status, headers: HEADERS });
}

/** New issuance requires a verified account; guest gameplay stays separate.
 * OFF by default; never changes existing authenticated admin or legacy issued records.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isPublicCustomLineupCreationEnabled()) return fail('not_found', 404);
  const config = creatorAuthConfiguration(request);
  if (!config) return fail('not_found', 404);
  const url = new URL(request.url);
  if (request.headers.get('origin') !== url.origin) return fail('forbidden', 403);
  if (url.search !== ''
    || request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
      !== 'application/json') return fail('invalid_selection', 400);

  // Authenticate before body processing, quota admission or frozen-answer materialization.
  // Ownership never comes from JSON, email, an unlisted URL or a creator cookie.
  const auth = creatorAuthClient(request, config);
  const account = await verifiedCreatorAccount(auth.client);
  if (!account) return auth.finish(fail('authentication_required', 401));
  // Reject a stale guest editor after another tab signs in. Legacy callers
  // may omit this fence; draft issuance still requires the exact account.
  const expectedAccount=request.headers.get('x-expected-account-id');
  if(expectedAccount!==null&&expectedAccount!==account.id)return auth.finish(fail('account_changed',409));

  const body = await readDailyResultJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) {
    return auth.finish(fail('invalid_selection', body.error === 'payload_too_large' ? 413 : 400));
  }

  // A public/unlisted puzzle must be named even though old admin v1/v2
  // challenges can still be read and old private test issuers are compatible.
  let payload = body.value;
  let expectedByline: string | null = null;
  let draft: SavedAccountDraft | undefined;
  if (payload && typeof payload === 'object' && !Array.isArray(payload) && Object.hasOwn(payload,'draftId')) {
    const input = payload as Record<string,unknown>;
    if (!accountCustomDraftsEnabled()) return auth.finish(fail('not_found',404));
    if (request.headers.get('x-expected-account-id') !== account.id) return auth.finish(fail('account_changed',409));
    // The old communityByline consented only to review. The strict key count rejects it.
    const listingRequested = Object.hasOwn(input,'publishByline');
    if (Object.keys(input).length !== (listingRequested ? 3 : 2) || !isAccountDraftId(input.draftId) || !isAccountDraftRevision(input.draftRevision))
      return auth.finish(fail('invalid_selection',400));
    try {
      const observed = await readAccountCustomDraft(createServerSupabaseClient(),account.id,input.draftId);
      if (!observed) return auth.finish(fail('not_found',404));
      if (observed.kind === 'issued') {
        if(observed.revision!==input.draftRevision)return auth.finish(fail('draft_conflict',409));
        // Recover the original immutable issuance without another quota reservation.
        const marker = createCustomLineupV2CreatorBrowserMarker(getDailyProgressionSecret());
        const finished = auth.finish(NextResponse.json({puzzleId:observed.puzzleId},{status:201,headers:HEADERS}));
        finished.headers.append('set-cookie',marker.creatorCookie(observed.puzzleId,request.url));
        return finished;
      }
      if (observed.revision !== input.draftRevision) return auth.finish(fail('draft_conflict',409));
      if (listingRequested) {
        // The confirmed revision must explicitly lose its opt-out before publishing.
        if (observed.payload.unlisted) return auth.finish(fail('draft_conflict',409));
        const preview = parseCustomLineupTitle(observed.payload.title);
        const command = preview.ok && parseCommunityCommand({ action:'publish', revision:0,
          puzzleId:'custom-lineup-v2-'+observed.id, title:preview.title, creator:input.publishByline });
        if (!command || command.action !== 'publish') return auth.finish(fail('invalid_selection',400));
        expectedByline = command.creator;
      }
      draft = observed;
      const variable = process.env.CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED === 'true';
      if (draft.payload.slots.some(slot=>slot===null) || (!variable && draft.payload.strikeLimit!==3))
        return auth.finish(fail('invalid_selection',400));
      payload = { title:draft.payload.title,canonicalPlayerIds:draft.payload.slots.map(slot=>slot!.playerId),
        ...(draft.payload.hintTypes ? {hintTypes:draft.payload.hintTypes} : {}),
        ...(variable ? {strikeLimit:draft.payload.strikeLimit} : {}) };
    } catch { return auth.finish(fail('creation_unavailable',503)); }
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)
    || !Object.prototype.hasOwnProperty.call(payload, 'canonicalPlayerIds')
    || !Object.prototype.hasOwnProperty.call(payload, 'title')
    || Object.keys(payload).some(key => key !== 'canonicalPlayerIds'
      && key !== 'title' && key !== 'strikeLimit' && key !== 'hintOrder' && key !== 'hintTypes')) {
    return auth.finish(fail('invalid_selection', 400));
  }
  const selected = payload as Record<string, unknown>;
  const hints = readCustomLineupHints(selected);
  if (hints === null) return auth.finish(fail('invalid_selection', 400));
  const hasExplicitLimit = Object.hasOwn(payload, 'strikeLimit');
  // Preserve the exact old two-property HTTP contract until the independent
  // server-owned rollout switch is enabled. Never trust an arbitrary client cap.
  const variableStrikesEnabled = process.env.CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED === 'true';
  const cap = hasExplicitLimit ? selected.strikeLimit : 3;
  if ((hasExplicitLimit && !variableStrikesEnabled)
    || (cap !== 1 && cap !== 2 && cap !== 3)) {
    return auth.finish(fail('invalid_selection', 400));
  }
  const title = parseCustomLineupTitle(selected.title);
  if (!title.ok) return auth.finish(fail('invalid_selection', 400));
  let canonicalPlayerIds: readonly string[];
  try {
    canonicalPlayerIds = createCustomLineupSelection(
      selected.canonicalPlayerIds as readonly string[],
    ).canonicalPlayerIds;
  } catch {
    return auth.finish(fail('invalid_selection', 400));
  }

  if (!validCreationLength(canonicalPlayerIds.length)) return auth.finish(fail('invalid_selection', 400));
  let stage: 'signing' | 'budget' | 'issuance' = 'signing';
  try {
    // Check signing configuration before reserving quota, and reserve before
    // expensive player snapshot materialization or immutable DB issuance.
    const creatorMarker = createCustomLineupV2CreatorBrowserMarker(getDailyProgressionSecret());
    stage = 'budget';
    const budget = await reservePublicCustomLineupCreation(request);
    if (!budget.allowed) {
      const response = fail('creation_limit_reached', 429);
      response.headers.set('retry-after', String(budget.retryAfterSeconds));
      return auth.finish(response);
    }

    stage = 'issuance';
    const service = createServerCustomLineupV2CreationService();
    const selection = { canonicalPlayerIds,
        ...(usesDefaultCustomLineupHints(hints) ? {} : { hintTypes: hints }),
        ...(hasExplicitLimit ? { strikeLimit: cap } : {}) };
    const submit = !!draft && !!expectedByline && isCommunityEnabled();
    const issued = draft ? await service.issueForAccount(selection,title.title,account.id,
      submit && expectedByline ? {...draft, expectedByline} : draft)
      : await service.issueForAccount(selection,title.title,account.id);
    const community = submit ? (issued.submitted ? 'public' : 'check') : undefined;
    const response = NextResponse.json({ puzzleId: issued.puzzleId, community }, {
      status: 201, headers: HEADERS,
    });
    const finished = auth.finish(response);
    // Auth session refresh can rebuild Set-Cookie. Append the preview marker last
    // to preserve both cookies; the marker is not an ownership credential.
    finished.headers.append('set-cookie', creatorMarker.creatorCookie(issued.puzzleId, request.url));
    return finished;
  } catch (error) {
    if (error instanceof ServerCustomLineupV2CreationError) {
      const status = error.kind === 'invalid_selection' ? 400
        : error.kind === 'unsupported_players' ? 422 : error.kind === 'draft_not_found' ? 404 : 409;
      return auth.finish(fail(error.kind, status));
    }
    // Never log the originating address, owner capability, submitted IDs,
    // error message, stack, or any hint/answer material.
    console.error(JSON.stringify({
      event: 'custom_lineup_creation_unavailable',
      stage,
      status: 503,
    }));
    return auth.finish(fail('creation_unavailable', 503));
  }
}
