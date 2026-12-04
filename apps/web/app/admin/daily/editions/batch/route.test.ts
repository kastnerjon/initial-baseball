import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST } from './route';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  read: vi.fn(),
  schedule: vi.fn(),
  issue: vi.fn(),
  find: vi.fn(),
  create: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('../../../../serverSupabaseClient', () => ({ createServerSupabaseClient: () => mocks }));
vi.mock('../../../../serverOfficialDailyEditorialDrafts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../serverOfficialDailyEditorialDrafts')>()),
  readOfficialDailyEditorialDraftPreview: mocks.read,
  scheduleOfficialDailyEditorialDraft: mocks.schedule,
  findOfficialDailyEditorialDraftForRecovery: mocks.find,
  createOfficialDailyEditorialDraft: mocks.create,
}));
vi.mock('../../../../serverOfficialDailyIssuance', () => ({ issuePrivateOfficialDaily: mocks.issue }));
import { parseOfficialDailyDraftInput } from '../../../../serverOfficialDailyEditorialDrafts';

const ticket = '907f33db-c38f-43c3-8e6b-a3aaf19bbd08';
const requested = {
  puzzleDate: '2035-01-01',
  title: 'Modern',
  editionNumber: 2,
  editionKey: 'modern',
  canonicalPlayerIds: Array.from({ length: 9 }, (_, i) => 'fixture-' + i),
};
const input = parseOfficialDailyDraftInput(requested, new Date('2034-01-01'));
const reviewed = {
  ...input,
  occurrenceId: ticket,
  revision: 4,
  status: 'draft',
  canSchedule: true,
  selections: input.selections.map(({ slot, canonicalPlayerId }) => ({
    slot,
    canonicalPlayerId,
    displayName: 'Fixture',
  })),
};
const send = (body: unknown = { ticket }) =>
  POST(
    new Request('https://fixture.invalid/', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );
function claim(preview: unknown) {
  mocks.rpc.mockResolvedValueOnce({ data: { lease: 'private', requested, reviewed: preview } });
}
beforeEach(() => {
  vi.resetAllMocks();
  for (const [key, value] of Object.entries({
    VERCEL_ENV: 'preview',
    OFFICIAL_DAILY_BATCH_QA_ENABLED: 'true',
    OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED: 'true',
    OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED: 'true',
    SUPABASE_URL: 'fixture',
    OFFICIAL_DAILY_BATCH_QA_DATABASE_URL: 'fixture',
  }))
    vi.stubEnv(key, value);
  mocks.rpc.mockResolvedValue({ data: true });
  mocks.read.mockResolvedValue(reviewed);
  mocks.issue.mockResolvedValue({ puzzleId: 'verified' });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it.each([
  ['VERCEL_ENV', 'production'],
  ['OFFICIAL_DAILY_BATCH_QA_ENABLED', 'false'],
  ['SUPABASE_URL', 'other'],
  ['OFFICIAL_DAILY_EDITOR_DRAFTS_ENABLED', 'false'],
])('disables mismatched %s', async (k, v) => {
  vi.stubEnv(k, v);
  expect((await send()).status).toBe(404);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it('accepts no editorial fields in transport', async () => {
  await send({ ticket, requested });
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it('prepares and privately records a draft without scheduling', async () => {
  claim(null);
  mocks.create.mockResolvedValue({ occurrenceId: ticket });
  expect(await (await send()).text()).toBe('');
  expect(mocks.rpc).toHaveBeenLastCalledWith('finish_daily_batch_item', {
    p_lease: 'private',
    p_preview: reviewed,
    p_puzzle: null,
    p_failed: false,
  });
  expect(mocks.schedule).not.toHaveBeenCalled();
  expect(mocks.issue).not.toHaveBeenCalled();
});
it('schedules the reviewed revision and verifies the next revision', async () => {
  claim(reviewed);
  await send();
  expect(mocks.schedule).toHaveBeenCalledWith(mocks, ticket, 4, 'chatops:assistant');
  expect(mocks.issue).toHaveBeenCalledWith(mocks, ticket, 5);
  expect(mocks.rpc).toHaveBeenLastCalledWith('finish_daily_batch_item', {
    p_lease: 'private',
    p_preview: null,
    p_puzzle: 'verified',
    p_failed: false,
  });
});
it.each(['scheduled', 'issued'])('recovers %s without rescheduling', async (status) => {
  claim(reviewed);
  mocks.read.mockResolvedValue({ ...reviewed, status, revision: 5, canSchedule: false });
  await send();
  expect(mocks.schedule).not.toHaveBeenCalled();
  expect(mocks.issue).toHaveBeenCalledWith(mocks, ticket, 5);
});
it.each([{ revision: 6 }, { title: 'Changed' }, { selections: [...reviewed.selections].reverse() }])(
  'holds changed review %j',
  async (change) => {
    claim(reviewed);
    mocks.read.mockResolvedValue({ ...reviewed, ...change });
    await send();
    expect(mocks.schedule).not.toHaveBeenCalled();
    expect(mocks.issue).not.toHaveBeenCalled();
  },
);
it('holds both transitions while issuance is off', async () => {
  claim(reviewed);
  vi.stubEnv('OFFICIAL_DAILY_EDITOR_ISSUANCE_ENABLED', 'false');
  await send();
  expect(mocks.schedule).not.toHaveBeenCalled();
  expect(mocks.issue).not.toHaveBeenCalled();
});
it('keeps uncertain outcomes private and retryable', async () => {
  claim(reviewed);
  mocks.issue.mockRejectedValue(new Error('private'));
  const response = await send();
  expect(response.status).toBe(204);
  expect(await response.text()).toBe('');
  expect(mocks.rpc).toHaveBeenLastCalledWith('finish_daily_batch_item', {
    p_lease: 'private',
    p_preview: null,
    p_puzzle: null,
    p_failed: true,
  });
});
