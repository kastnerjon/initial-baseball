import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST } from './route';

const handler = vi.hoisted(() => vi.fn(async (_request: Request) => new Response(null, { status: 204 })));
vi.mock('../../../../../../app/admin/daily/editions/batch/route', () => ({ POST: handler }));

const qaUrl = 'https://iklbnlicgsxxhaoiscor.supabase.co';
const request = () => new Request('https://fixture.invalid/admin/daily/editions/batch', { method: 'POST' });

beforeEach(() => {
  handler.mockClear();
  vi.stubEnv('SUPABASE_URL', qaUrl);
  vi.stubEnv('OFFICIAL_DAILY_BATCH_QA_DATABASE_URL', qaUrl);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-fixture-only');
});
afterEach(() => vi.unstubAllEnvs());

it('delegates only when the isolated database is configured', async () => {
  const req = request();
  expect((await POST(req)).status).toBe(204);
  expect(handler).toHaveBeenCalledTimes(1);
  expect(handler).toHaveBeenCalledWith(req);
});
it.each([
  ['SUPABASE_URL', 'https://other.invalid'],
  ['OFFICIAL_DAILY_BATCH_QA_DATABASE_URL', 'https://other.invalid'],
  ['SUPABASE_SERVICE_ROLE_KEY', ''],
])('rejects incorrect %s without invoking the shared handler', async (key, value) => {
  vi.stubEnv(key, value);
  expect((await POST(request())).status).toBe(404);
  expect(handler).not.toHaveBeenCalled();
});
it('rejects matching non-QA database settings', async () => {
  vi.stubEnv('SUPABASE_URL', 'https://other.invalid');
  vi.stubEnv('OFFICIAL_DAILY_BATCH_QA_DATABASE_URL', 'https://other.invalid');
  expect((await POST(request())).status).toBe(404);
  expect(handler).not.toHaveBeenCalled();
});
