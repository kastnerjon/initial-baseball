import assert from 'node:assert/strict';
import test from 'node:test';
import { runQARelease } from './qa-original-primary-release.mjs';

const origin = 'https://initial-baseball-test00001-kastnerjons-projects.vercel.app';
const route = `${origin}/admin/daily/original-primary/release`;
const fakeToken = 'test-only-no-authority-01234567890123456789';
const env = {
  IB_QA_RELEASE_MODE: 'probe', IB_QA_PRIMARY_RELEASE_SCHEDULED: 'false',
  IB_QA_RELEASE_CUTOFF: '2026-12-09', IB_QA_RELEASE_END: '2026-12-10',
  IB_QA_RELEASE_ORIGIN: origin, IB_QA_RELEASE_SHARE_URL: `${origin}/?_vercel_share=synthetic-test-share`,
  IB_QA_RELEASE_TOKEN: fakeToken,
};
const before = new Date('2026-12-09T07:59:59Z');
const boundary = new Date('2026-12-09T08:00:00Z');
const nextBoundary = new Date('2026-12-10T08:00:00Z');
const json = (status, value) => Response.json(value, { status });
const protection = () => new Response(null, { status: 302, headers: { location: 'https://vercel.com/login' } });
const share = (location = route) => new Response(null, { status: 307, headers: {
  location, 'set-cookie': '_vercel_jwt=synthetic.cookie.value; Secure; HttpOnly; Path=/',
} });
function simulatedFetch(responses) {
  const calls = [];
  return { calls, fetcher: async (url, options) => {
    assert.equal(new URL(url).origin, origin);
    assert.equal(options.redirect, 'manual');
    calls.push({ url, options });
    assert.ok(responses.length, 'unexpected outbound request');
    return responses.shift();
  } };
}
const probeResponses = () => [protection(), share(),
  json(401, { error: 'Scheduler credentials required.' }), json(401, { error: 'Scheduler credentials required.' }),
  json(400, { error: 'Release does not accept parameters.' }), json(400, { error: 'Release does not accept parameters.' }),
  json(403, { error: 'Cross-origin request rejected.' }), json(200, { status: 'inactive' })];
const scheduled = { ...env, IB_QA_RELEASE_MODE: 'scheduled', IB_QA_PRIMARY_RELEASE_SCHEDULED: 'true' };

test('default inactive and out-of-window scheduled calls perform no network requests', async () => {
  const noNetwork = async () => { assert.fail('network call'); };
  assert.deepEqual(await runQARelease({ IB_QA_RELEASE_MODE: 'scheduled' }, { fetcher: noNetwork }), { outcome: 'skipped' });
  for (const now of [before, new Date('2026-12-09T10:00:00Z'), new Date('2026-12-11T08:00:00Z')]) {
    assert.deepEqual(await runQARelease(scheduled, { now, fetcher: noNetwork }), { outcome: 'skipped' });
  }
});
test('prospective probe verifies five rejections then an actual bodyless inactive POST', async () => {
  const { calls, fetcher } = simulatedFetch(probeResponses());
  assert.deepEqual(await runQARelease(env, { now: before, fetcher }), { outcome: 'probe-passed', checks: 6 });
  assert.equal(calls.length, 8);
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[1].options.method, 'GET');
  assert.equal(new URL(calls[1].url).pathname, new URL(route).pathname);
  assert.equal(calls[1].options.headers, undefined);
  assert.equal(calls[2].options.headers.authorization, undefined);
  assert.equal(calls[4].options.body, '{}');
  assert.equal(calls[7].url, route);
  assert.equal(calls[7].options.method, 'POST');
  assert.equal(calls[7].options.body, undefined);
  assert.equal(calls[7].options.headers.authorization, `Bearer ${fakeToken}`);
});
test('scheduled runs at both real Pacific date boundaries verify exact returned date', async () => {
  for (const [now, date] of [[boundary, '2026-12-09'], [nextBoundary, '2026-12-10']]) {
    const { calls, fetcher } = simulatedFetch([protection(), share(), json(200, { status: 'released', puzzleDate: date })]);
    assert.deepEqual(await runQARelease(scheduled, { now, fetcher }), { outcome: 'released', puzzleDate: date });
    assert.equal(calls[2].url, route);
    assert.equal(calls[2].options.body, undefined);
  }
});
test('summer Pacific midnight is observed at 07 UTC, not a hardcoded winter offset', async () => {
  const e = { ...scheduled, IB_QA_RELEASE_CUTOFF: '2027-07-01', IB_QA_RELEASE_END: '2027-07-02' };
  const { fetcher } = simulatedFetch([protection(), share(), json(200, { status: 'released', puzzleDate: '2027-07-01' })]);
  assert.deepEqual(await runQARelease(e, { now: new Date('2027-07-01T07:00:00Z'), fetcher }), { outcome: 'released', puzzleDate: '2027-07-01' });
});
test('fails closed before any request for invalid dates, active probes, mutable aliases or mismatched shares', async () => {
  const noNetwork = async () => { assert.fail('network call'); };
  for (const e of [
    { ...env, IB_QA_RELEASE_ORIGIN: 'https://initial-baseball-web.vercel.app' },
    { ...env, IB_QA_RELEASE_ORIGIN: 'https://initial-baseball-web-git-qa-officia-2a5bf9-kastnerjons-projects.vercel.app' },
    { ...env, IB_QA_RELEASE_SHARE_URL: 'https://elsewhere.example/?_vercel_share=synthetic-test-share' },
    { ...env, IB_QA_RELEASE_SHARE_URL: `${origin}/?_vercel_share=synthetic-test-share&extra=1` },
    { ...env, IB_QA_RELEASE_CUTOFF: '2026-02-30' },
    { ...env, IB_QA_RELEASE_END: '2026-12-15' },
    { ...env, IB_QA_PRIMARY_RELEASE_SCHEDULED: 'true' },
    { ...env, IB_QA_RELEASE_TOKEN: '' },
  ]) await assert.rejects(runQARelease(e, { now: before, fetcher: noNetwork }));
  await assert.rejects(runQARelease(env, { now: boundary, fetcher: noNetwork }), /prospective/);
});
test('never forwards credentials if deployment protection fails or bootstrap redirects elsewhere', async () => {
  for (const [responses, expectedCalls] of [[ [new Response(null, { status: 405 })], 1 ],
    [ [protection(), share('https://evil.example/')], 2 ],
    [ [protection(), new Response(null, { status: 307, headers: { location: route } })], 2 ]]) {
    const { calls, fetcher } = simulatedFetch(responses);
    await assert.rejects(runQARelease(env, { now: before, fetcher }));
    assert.equal(calls.length, expectedCalls);
    assert.ok(calls.every((c) => c.options.headers === undefined));
  }
});
test('rejects redirects, inactive, mismatched date, extra response fields and transport failures without logging secrets', async () => {
  for (const response of [share('https://evil.example'), json(200, { status: 'inactive' }),
    json(200, { status: 'released', puzzleDate: '2026-12-08' }),
    json(200, { status: 'released', puzzleDate: '2026-12-09', token: fakeToken })]) {
    const { calls, fetcher } = simulatedFetch([protection(), share(), response]);
    await assert.rejects(runQARelease(scheduled, { now: boundary, fetcher }), (error) => !error.message.includes(fakeToken));
    assert.equal(calls.length, 3);
  }
  await assert.rejects(runQARelease(env, { now: before, fetcher: async () => { throw new Error(fakeToken); } }),
    { message: 'protection check: transport failure' });
});
