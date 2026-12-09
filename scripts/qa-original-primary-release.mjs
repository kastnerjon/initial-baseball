import { pathToFileURL } from 'node:url';

const routePath = '/admin/daily/original-primary/release';
const immutableQAHost = /^initial-baseball-[a-z0-9]{9}-kastnerjons-projects\.vercel\.app$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const tokenPattern = /^[A-Za-z0-9._~-]{32,512}$/;
const sharePattern = /^[A-Za-z0-9._~-]{16,512}$/;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);

class SchedulerFailure extends Error {}
function requireCheck(condition, stage) {
  if (!condition) throw new SchedulerFailure(stage);
}
function dateValue(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}
function pacificClock(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
function getConfig(env, now) {
  const mode = env.IB_QA_RELEASE_MODE;
  requireCheck(mode === 'probe' || mode === 'scheduled', 'invalid operation');
  const active = env.IB_QA_PRIMARY_RELEASE_SCHEDULED === 'true';
  if (mode === 'scheduled' && !active) return null;
  requireCheck(mode !== 'probe' || !active, 'disable scheduled calls before probe');
  const cutoff = env.IB_QA_RELEASE_CUTOFF;
  const end = env.IB_QA_RELEASE_END;
  requireCheck(dateValue(cutoff) && dateValue(end) && cutoff <= end &&
    (Date.parse(end) - Date.parse(cutoff)) / 86400000 <= 2, 'invalid QA date window');
  const clock = pacificClock(now);
  if (mode === 'scheduled' && (clock.date < cutoff || clock.date > end || clock.hour > 1)) return null;
  requireCheck(mode !== 'probe' || clock.date < cutoff, 'probe requires a prospective cutoff');
  const origin = env.IB_QA_RELEASE_ORIGIN;
  let host;
  let share;
  try {
    host = new URL(origin);
    share = new URL(env.IB_QA_RELEASE_SHARE_URL);
  } catch { throw new SchedulerFailure('invalid immutable QA origin or share configuration'); }
  requireCheck(host.protocol === 'https:' && immutableQAHost.test(host.hostname) &&
    host.origin === origin && host.href === `${origin}/`, 'not an immutable QA deployment origin');
  requireCheck(share.origin === origin && !share.username && !share.password &&
    share.pathname === '/' && !share.hash && [...share.searchParams.keys()].length === 1 &&
    sharePattern.test(share.searchParams.get('_vercel_share') ?? ''), 'share must bind to the exact QA origin');
  requireCheck(tokenPattern.test(env.IB_QA_RELEASE_TOKEN ?? ''), 'invalid dedicated QA release credential');
  const route = `${origin}${routePath}`;
  const bootstrap = new URL(route);
  bootstrap.searchParams.set('_vercel_share', share.searchParams.get('_vercel_share'));
  return { mode, origin, route, bootstrap, token: env.IB_QA_RELEASE_TOKEN, date: clock.date };
}

async function request(fetcher, url, options, stage) {
  try {
    return await fetcher(url, { ...options, redirect: 'manual', signal: AbortSignal.timeout(15000) });
  } catch { throw new SchedulerFailure(`${stage}: transport failure`); }
}
async function checkJson(response, expectedStatus, expected, stage) {
  requireCheck(response.status === expectedStatus, `${stage}: unexpected HTTP status`);
  requireCheck((response.headers.get('content-type') ?? '').includes('application/json'), `${stage}: non-JSON response`);
  let value;
  try { value = await response.json(); } catch { throw new SchedulerFailure(`${stage}: invalid JSON`); }
  requireCheck(value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, val]) => value[key] === val), `${stage}: unexpected response contract`);
}

export async function runQARelease(env, { now = new Date(), fetcher = fetch } = {}) {
  const config = getConfig(env, now);
  if (!config) return { outcome: 'skipped' };
  // GET on this POST-only route cannot start a Daily, even if protection fails.
  const protectedResponse = await request(fetcher, config.route, { method: 'GET' }, 'protection check');
  requireCheck(redirectStatuses.has(protectedResponse.status) || [401, 403].includes(protectedResponse.status),
    'deployment is not protected');
  const bootstrap = await request(fetcher, config.bootstrap.href, { method: 'GET' }, 'scoped share bootstrap');
  requireCheck(redirectStatuses.has(bootstrap.status), 'scoped share did not redirect');
  let redirect;
  try { redirect = new URL(bootstrap.headers.get('location'), config.origin); }
  catch { throw new SchedulerFailure('invalid scoped share redirect'); }
  requireCheck(bootstrap.headers.has('location') && redirect.origin === config.origin &&
    redirect.pathname === routePath && !redirect.search && !redirect.hash,
  'scoped share redirect escaped the release route');
  // Never follow redirects or output cookies, response headers, URLs or bodies.
  const cookies = bootstrap.headers.getSetCookie().map((value) => value.split(';', 1)[0]);
  const authCookies = cookies.filter((value) => value.startsWith('_vercel_jwt='));
  requireCheck(authCookies.length === 1 && /^_vercel_jwt=[A-Za-z0-9._~-]{16,8192}$/.test(authCookies[0]),
    'missing scoped access cookie');
  const cookie = authCookies[0];
  const headers = { cookie, authorization: `Bearer ${config.token}` };
  const post = (url, extra = {}) => request(fetcher, url, { method: 'POST', headers, ...extra }, 'release POST');
  if (config.mode === 'probe') {
    await checkJson(await post(config.route, { headers: { cookie } }), 401,
      { error: 'Scheduler credentials required.' }, 'missing bearer');
    await checkJson(await post(config.route, { headers: { ...headers, authorization: 'Bearer invalid-qa-probe' } }), 401,
      { error: 'Scheduler credentials required.' }, 'wrong bearer');
    await checkJson(await post(config.route, { body: '{}', headers: { ...headers, 'content-type': 'application/json' } }), 400,
      { error: 'Release does not accept parameters.' }, 'payload rejection');
    await checkJson(await post(`${config.route}?date=2000-01-01`), 400,
      { error: 'Release does not accept parameters.' }, 'query rejection');
    await checkJson(await post(config.route, { headers: { ...headers, origin: 'https://invalid.example' } }), 403,
      { error: 'Cross-origin request rejected.' }, 'origin rejection');
    await checkJson(await post(config.route), 200, { status: 'inactive' }, 'authenticated bodyless probe');
    return { outcome: 'probe-passed', checks: 6 };
  }
  await checkJson(await post(config.route), 200, { status: 'released', puzzleDate: config.date }, 'scheduled release');
  return { outcome: 'released', puzzleDate: config.date };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const result = await runQARelease(process.env);
    console.log(JSON.stringify(result));
  } catch (error) {
    // Only fixed, credential-free stage names are ever printed.
    console.error(error instanceof SchedulerFailure ? error.message : 'QA release failed');
    process.exitCode = 1;
  }
}
