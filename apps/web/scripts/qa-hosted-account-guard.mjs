import assert from 'node:assert/strict';

export const REPO = 'kastnerjon/initial-baseball';
export const BRANCH = 'qa/official-daily-bd26d456';
export const ORIGIN = 'https://initial-baseball-web-git-qa-officia-2a5bf9-kastnerjons-projects.vercel.app';
export const QA_DB = 'https://iklbnlicgsxxhaoiscor.supabase.co';
export const AUDIENCE = 'https://initial-baseball-web-git-qa-officia-2a5bf9-kastnerjons-projects.vercel.app';
export const WORKFLOW = REPO + '/.github/workflows/qa-hosted-account-candidate.yml@refs/heads/main';

export function parseRequest(value) {
  const m = typeof value === 'string' && value.match(/^\/qa-account-candidate ([0-9a-f]{40}) (dpl_[A-Za-z0-9]{10,64})(?: (readiness|community|retirement|gameplay|gameplay-webkit|gameplay-resilience|pause|comparison|sample-on|sample-off|today-pair) (daily-\d{4}-\d{2}-\d{2}-editorial-[a-f0-9]{8})(?: (daily-ed-v1-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}))?)?$/);
  assert.ok(m && m[0] === value, 'Invalid exact QA command');
  assert.equal(m[3]==='today-pair', Boolean(m[5]), 'Only the Today pair needs a named UUIDv4');
  const request = {sha:m[1],deployment:m[2]};
  if (!m[3]) return request;
  const date=m[4].slice(6,16), ts=Date.parse(date+'T00:00:00Z');
  assert.ok(Number.isFinite(ts) && new Date(ts).toISOString().slice(0,10)===date,'Invalid exact QA date');
  return {...request,mode:m[3],lineupId:m[4],date,...(m[5]?{namedId:m[5]}:{})};
}

export function assertQaDay(request,now=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',
    year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  const today=parts.year+'-'+parts.month+'-'+parts.day;
  if(request.mode==='readiness') assert.ok(request.date<today,'Readiness requires an exact past replay');
  if(['today-pair','sample-on','sample-off','community','retirement','gameplay','gameplay-webkit','gameplay-resilience','pause','comparison'].includes(request.mode)) assert.equal(request.date,today,'Gameplay requires today’s exact prepared QA puzzle');
}

// The operator confirms the live alias externally before posting this
// acknowledgement. Bind it to the same source and the current run attempt.
export function pauseAcknowledgement(comment, request, run, attempt, since) {
  if (comment.user?.id !== 39913552 || comment.author_association !== 'OWNER'
    || comment.created_at !== comment.updated_at || !(Date.parse(comment.created_at) >= since)) return null;
  const parts = typeof comment.body === 'string'
    && comment.body.match(/^\/qa-account-paused ([0-9]+) ([0-9]+) ([0-9a-f]{40}) (dpl_[A-Za-z0-9]{10,64})$/);
  if (!parts || parts[0] !== comment.body || parts[1] !== run || parts[2] !== attempt
    || parts[3] !== request.sha || parts[4] === request.deployment) return null;
  return {...request, deployment:parts[4]};
}

// These immutable QA-only builds share the reviewed runtime tree. Historical
// Vercel status is acceptable only for these two comparison fixtures.
export const COMPARISON_SHA='f16ea053aa763e2cd6f4b00c4d7c9a51d8e05f19';
export const COMPARISON_TARGETS=Object.freeze({
  baseline:'dpl_BYK2r37atH8Ms5swjsnnt9JCcouW',
  paused:'dpl_6Qg1Kx7gDySLGXQuzBsoZmQU9GMf',
});
export function isComparisonFixture(request){
  return request.mode==='comparison'&&request.sha===COMPARISON_SHA
    && Object.values(COMPARISON_TARGETS).includes(request.deployment);
}
export function comparisonAcknowledgement(comment,request,run,attempt,since,phase){
  const deployment=COMPARISON_TARGETS[phase];
  if (!deployment||request.mode!=='comparison'||request.sha!==COMPARISON_SHA
    || comment.user?.id!==39913552||comment.author_association!=='OWNER'
    || comment.created_at!==comment.updated_at||!(Date.parse(comment.created_at)>=since)) return null;
  const command='/qa-account-comparison-alias '+run+' '+attempt+' '+request.sha+' '+deployment+' '+phase;
  return comment.body===command?{...request,deployment}:null;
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
