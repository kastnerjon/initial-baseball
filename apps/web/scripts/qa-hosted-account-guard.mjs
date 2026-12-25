import assert from 'node:assert/strict';

export const REPO = 'kastnerjon/initial-baseball';
export const BRANCH = 'qa/official-daily-bd26d456';
export const ORIGIN = 'https://initial-baseball-web-git-qa-officia-2a5bf9-kastnerjons-projects.vercel.app';
export const QA_DB = 'https://iklbnlicgsxxhaoiscor.supabase.co';
export const AUDIENCE = 'https://initial-baseball-web-git-qa-officia-2a5bf9-kastnerjons-projects.vercel.app';
export const WORKFLOW = REPO + '/.github/workflows/qa-hosted-account-candidate.yml@refs/heads/main';

export function parseRequest(value) {
  const m = typeof value === 'string' && value.match(/^\/qa-account-candidate ([0-9a-f]{40}) (dpl_[A-Za-z0-9]{10,64})(?: (readiness|gameplay) (daily-\d{4}-\d{2}-\d{2}-editorial-[a-f0-9]{8}))?$/);
  assert.ok(m && m[0] === value, 'Invalid exact QA command');
  const request = {sha:m[1],deployment:m[2]};
  if (!m[3]) return request;
  const date=m[4].slice(6,16), ts=Date.parse(date+'T00:00:00Z');
  assert.ok(Number.isFinite(ts) && new Date(ts).toISOString().slice(0,10)===date,'Invalid exact QA date');
  return {...request,mode:m[3],lineupId:m[4],date};
}

export function assertQaDay(request,now=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',
    year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  const today=parts.year+'-'+parts.month+'-'+parts.day;
  if(request.mode==='readiness') assert.ok(request.date<today,'Readiness requires an exact past replay');
  if(request.mode==='gameplay') assert.equal(request.date,today,'Gameplay requires today’s exact prepared QA puzzle');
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
  assert.equal(statuses?.sha, request.sha, 'Commit status SHA mismatch');
  const suffix = request.deployment.slice(4);
  const expected = 'https://vercel.com/kastnerjons-projects/initial-baseball-web/' + suffix;
  assert.ok(statuses?.statuses?.some(s => s.context === 'Vercel' && s.state === 'success'
    && s.target_url === expected), 'Expected successful Vercel deployment status absent');
}

// A redirect to an arbitrary app or an app-generated JSON denial is not proof of Vercel protection.
export function assertProtection(status, location, contentType, body) {
  let redirect = false;
  try {
    const target = new URL(location);
    redirect = [302,307].includes(status) && target.origin === 'https://vercel.com'
      && !target.username && !target.password && ['/sso-api','/login'].includes(target.pathname);
  } catch { /* not a recognized Vercel redirect */ }
  const denial = [401,403].includes(status) && /^text\/html(?:;|$)/i.test(contentType ?? '')
    && /<title>\s*Authentication Required\s*<\/title>/i.test(body ?? '');
  assert.ok(redirect || denial, 'QA hosting protection not proven');
}

// The existing isolated Environment is authoritative for opaque keys. A legacy JWT
// carries its project reference; refuse a wrong-project or non-service JWT before any request.
export function assertQaRole(role) {
  assert.ok(typeof role === 'string' && role.length > 32, 'Dedicated isolated QA credential required');
  if (role.startsWith('sb_secret_')) return;
  let valid = false;
  try {
    const parts = role.split('.');
    if (parts.length === 3) {
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      valid = claims.role === 'service_role' && claims.ref === new URL(QA_DB).hostname.split('.')[0];
    }
  } catch { /* do not expose the credential or decoded claims */ }
  assert.ok(valid, 'Legacy QA service-role project mismatch');
}
