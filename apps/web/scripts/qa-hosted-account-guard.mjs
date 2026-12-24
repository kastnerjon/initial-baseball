import assert from 'node:assert/strict';

export const REPO = 'kastnerjon/initial-baseball';
export const BRANCH = 'qa/official-daily-bd26d456';
export const ORIGIN = 'https://initial-baseball-web-git-qa-officia-2a5bf9-kastnerjons-projects.vercel.app';
export const QA_DB = 'https://iklbnlicgsxxhaoiscor.supabase.co';
export const AUDIENCE = 'https://initial-baseball-web-git-qa-officia-2a5bf9-kastnerjons-projects.vercel.app';
export const WORKFLOW = REPO + '/.github/workflows/qa-hosted-account-candidate.yml@refs/heads/main';

export function parseRequest(value) {
  const m = typeof value === 'string' && value.match(/^\/qa-account-candidate ([0-9a-f]{40}) (dpl_[A-Za-z0-9]{10,64})$/);
  assert.ok(m && m[0] === value, 'Invalid exact QA command');
  return { sha: m[1], deployment: m[2] };
}
export function sameOrigin(value) {
  try { const url = new URL(value); return url.origin === ORIGIN && !url.username && !url.password; }
  catch { return false; }
}
export function assertIdentity(claims, now = Date.now() / 1000) {
  assert.ok(claims.iss === 'https://token.actions.githubusercontent.com'
    && claims.aud === AUDIENCE && claims.repository === REPO
    && claims.ref === 'refs/heads/main' && claims.environment === 'qa-custom-account'
    && claims.workflow_ref === WORKFLOW && Number.isFinite(claims.exp)
    && claims.exp > now + 30, 'Unexpected runner identity');
}
export function assertCandidate(branch, statuses, request) {
  assert.equal(branch?.commit?.sha, request.sha, 'Protected branch moved');
  const suffix = request.deployment.slice(4);
  const expected = 'https://vercel.com/kastnerjons-projects/initial-baseball-web/' + suffix;
  assert.ok(statuses?.statuses?.some(s => s.context === 'Vercel' && s.state === 'success'
    && s.target_url === expected), 'Expected successful Vercel deployment status absent');
}
