import 'server-only';
import { readCustomLineupHints, usesDefaultCustomLineupHints, validCreationLength } from './customCreationRules';
import { parseCustomLineupTitle, type HintType } from '@initial-baseball/shared';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  createCustomLineupIssuedChallenge,
  createCustomLineupSelection,
  type CustomLineupIssuedChallenge,
  type CustomLineupStrikeLimit,
  type PermanentDailyIssuedClueSnapshot,
} from '@initial-baseball/daily';
import type { SupabaseClient } from '@supabase/supabase-js';
import { materializeCustomLineupV2IssuedClueSnapshot } from './materializePermanentDailyIssuedClueSnapshot';
import { createServerSupabaseClient } from './serverSupabaseClient';
import { createSupabaseCustomLineupV2IssuedWriter } from './supabaseCustomLineupV2IssuedWriter';
import { commitAccountCustomDraft } from './serverAccountCustomDrafts';
import type { DraftForIssue } from './serverAccountCustomDrafts';

export type ServerCustomLineupV2CreationErrorKind =
  'invalid_selection' | 'unsupported_players' | 'immutable_conflict' | 'draft_conflict' | 'draft_not_found';

export class ServerCustomLineupV2CreationError extends Error {
  constructor(readonly kind: ServerCustomLineupV2CreationErrorKind) {
    super('Private Custom Lineup v2 issuance could not be completed.');
    this.name = 'ServerCustomLineupV2CreationError';
  }
}

type IssuedRepository = Pick<ReturnType<typeof createSupabaseCustomLineupV2IssuedWriter>, 'insertIfAbsent'>;
interface Dependencies {
  createSupabaseClient: (env: Record<string, string | undefined>) => SupabaseClient;
  createRepository: (client: SupabaseClient) => IssuedRepository;
  materializeClues: (ids: readonly string[], hints: readonly HintType[]) => PermanentDailyIssuedClueSnapshot;
  mintUuid: () => string;
  mintOwnerCapability?: () => string;
  issuedAt: () => string;
}
const DEFAULT: Dependencies = {
  createSupabaseClient: createServerSupabaseClient,
  createRepository: createSupabaseCustomLineupV2IssuedWriter,
  materializeClues: (ids, hints) => materializeCustomLineupV2IssuedClueSnapshot(ids, undefined, undefined, hints),
  mintUuid: randomUUID,
  mintOwnerCapability: () => randomBytes(32).toString('base64url'),
  issuedAt: () => new Date().toISOString(),
};

/**
 * Private service only. The future admin HTTP boundary must check authorization,
 * same-origin and signing configuration BEFORE calling issue. Never return a clue.
 */
export function createServerCustomLineupV2CreationService({
  environment = process.env,
  dependencies = DEFAULT,
}: {
  environment?: Record<string, string | undefined>;
  dependencies?: Dependencies;
} = {}) {
  async function issueInternal(
    payload: unknown, displayTitle: string | undefined,
    ownerMode: 'none' | 'capability' | 'account', creatorAccountId?: string, draft?: DraftForIssue,
  ): Promise<{ puzzleId: string; ownerCapability: string | null; submitted?: boolean }> {
      if (ownerMode === 'account' && (!creatorAccountId
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(creatorAccountId))) {
        throw new ServerCustomLineupV2CreationError('invalid_selection');
      }
      const { ids, strikeLimit, hints } = readSelection(payload);
      if (ownerMode === 'account' ? !validCreationLength(ids.length) : !usesDefaultCustomLineupHints(hints)) {
        throw new ServerCustomLineupV2CreationError('invalid_selection');
      }
      // This server-owned rollout gate is independent of the public Custom/Auth flags.
      // Never issue an unplayable nondefault rule before reviewed progression is ready.
      if (strikeLimit !== 3 && (ownerMode !== 'account'
        || environment.CUSTOM_LINEUP_VARIABLE_STRIKES_ENABLED !== 'true')) {
        throw new ServerCustomLineupV2CreationError('invalid_selection');
      }
      const parsedTitle = displayTitle === undefined ? null : parseCustomLineupTitle(displayTitle);
      if ((ownerMode !== 'none' && !parsedTitle?.ok) || (parsedTitle !== null && !parsedTitle.ok)) {
        throw new ServerCustomLineupV2CreationError('invalid_selection');
      }
      if(draft){
        const frozenTitle=parseCustomLineupTitle(draft.payload.title);
        const frozenHints=readCustomLineupHints(draft.payload);
        if(ownerMode!=='account'||!frozenTitle.ok||!parsedTitle?.ok||frozenTitle.title!==parsedTitle.title
          ||draft.payload.slots.some(slot=>slot===null)
          ||JSON.stringify(ids)!==JSON.stringify(draft.payload.slots.map(slot=>slot!.playerId))
          ||draft.payload.strikeLimit!==strikeLimit||JSON.stringify(frozenHints)!==JSON.stringify(hints)){
          throw new ServerCustomLineupV2CreationError('invalid_selection');
        }
      }
      let requested: CustomLineupIssuedChallenge;
      try {
        const clueSnapshot = dependencies.materializeClues(ids, hints);
        requested = createCustomLineupIssuedChallenge({
          puzzleId: `custom-lineup-v2-${draft?.id ?? dependencies.mintUuid()}`,
          canonicalPlayerIds: ids,
          strikeLimit,
          clueSnapshot,
          issuedAt: dependencies.issuedAt(),
        });
      } catch {
        // Never reflect unknown canonical player IDs or unrevealed hint contents.
        throw new ServerCustomLineupV2CreationError('unsupported_players');
      }

      // The management capability is separate from both the unlisted play URL
      // and the creator-preview cookie. Only its digest enters persistence.
      const ownerCapability = ownerMode === 'capability'
        ? (dependencies.mintOwnerCapability ?? DEFAULT.mintOwnerCapability!)() : null;
      if (ownerCapability !== null && !/^[A-Za-z0-9_-]{43}$/.test(ownerCapability)) {
        throw new Error('Owner capability mint failed.');
      }
      const ownerDigest = ownerCapability === null ? undefined
        : createHash('sha256').update(ownerCapability, 'utf8').digest('hex');
      const client = dependencies.createSupabaseClient(environment);
      const normalizedTitle = parsedTitle?.ok ? parsedTitle.title : undefined;
      if (draft) {
        if (ownerMode !== 'account' || !creatorAccountId || !normalizedTitle) throw new ServerCustomLineupV2CreationError('invalid_selection');
        const committed = await commitAccountCustomDraft(client, creatorAccountId, draft, requested, normalizedTitle);
        if (committed.kind === 'not_found') throw new ServerCustomLineupV2CreationError('draft_not_found');
        if (committed.kind === 'conflict') throw new ServerCustomLineupV2CreationError('draft_conflict');
        if (committed.kind !== 'issued' || committed.puzzleId !== requested.puzzleId || committed.revision !== draft.revision) throw new Error('Draft issuance unavailable');
        return { puzzleId: committed.puzzleId, ownerCapability: null, ...(committed.submitted ? {submitted:true} : {}) };
      }
      const repository = dependencies.createRepository(client);
      const result = ownerMode === 'account'
        ? await repository.insertIfAbsent(requested, normalizedTitle, undefined, creatorAccountId)
        : ownerDigest === undefined
        ? await repository.insertIfAbsent(requested, normalizedTitle)
        : await repository.insertIfAbsent(requested, normalizedTitle, ownerDigest);
      // A UUID collision must not masquerade as successfully issued content.
      if (result.status !== 'inserted'
        || JSON.stringify(result.challenge) !== JSON.stringify(requested)) {
        throw new ServerCustomLineupV2CreationError('immutable_conflict');
      }
      return { puzzleId: requested.puzzleId, ownerCapability };
  }
  return {
    async issue(payload: unknown, displayTitle?: string): Promise<{ puzzleId: string }> {
      const result = await issueInternal(payload, displayTitle, 'none');
      return { puzzleId: result.puzzleId };
    },
    /**
     * Internal trusted service. HTTP callers MUST obtain creatorAccountId from
     * verifiedCreatorAccount(getUser()), never from submitted payload or email.
     */
    async issueForAccount(payload: unknown, displayTitle: string, creatorAccountId: string, draft?: DraftForIssue):
      Promise<{ puzzleId: string; submitted?: boolean }> {
      const result = await issueInternal(payload, displayTitle, 'account', creatorAccountId, draft);
      return { puzzleId: result.puzzleId, ...(result.submitted ? {submitted:true} : {}) };
    },
    async issueAnonymous(payload: unknown, displayTitle: string): Promise<{
      puzzleId: string; ownerCapability: string;
    }> {
      const result = await issueInternal(payload, displayTitle, 'capability');
      if (result.ownerCapability === null) throw new Error('Missing owner capability.');
      return { puzzleId: result.puzzleId, ownerCapability: result.ownerCapability };
    },
  };
}

function readSelection(payload: unknown): { ids: readonly string[]; strikeLimit: CustomLineupStrikeLimit; hints: readonly HintType[] } {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ServerCustomLineupV2CreationError('invalid_selection');
  }
  const fields = Object.keys(payload);
  if (!Object.hasOwn(payload, 'canonicalPlayerIds') || fields.length > 3
    || fields.some(field => field !== 'canonicalPlayerIds' && field !== 'strikeLimit'
      && field !== 'hintOrder' && field !== 'hintTypes')) {
    throw new ServerCustomLineupV2CreationError('invalid_selection');
  }
  // Only absent strikeLimit defaults to three. Explicit null/undefined and strings fail.
  const input = payload as Record<string, unknown>;
  const strikeLimit = Object.hasOwn(input, 'strikeLimit') ? input.strikeLimit : 3;
  if (strikeLimit !== 1 && strikeLimit !== 2 && strikeLimit !== 3) {
    throw new ServerCustomLineupV2CreationError('invalid_selection');
  }
  try {
    const ids = createCustomLineupSelection(
      input.canonicalPlayerIds as readonly string[],
    ).canonicalPlayerIds;
    const hints = readCustomLineupHints(input);
    if (hints === null) throw new Error('Invalid Custom Lineup hints.');
    return { ids, strikeLimit, hints };
  } catch {
    throw new ServerCustomLineupV2CreationError('invalid_selection');
  }
}
