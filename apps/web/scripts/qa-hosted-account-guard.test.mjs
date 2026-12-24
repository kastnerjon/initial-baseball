import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseRequest, sameOrigin, assertIdentity, assertCandidate, ORIGIN, REPO, AUDIENCE, WORKFLOW } from './qa-hosted-account-guard.mjs';

const sha='a'.repeat(40),deployment='dpl_1234567890abcdefgh',cmd='/qa-account-candidate '+sha+' '+deployment;
test('accept only exact bounded command; never caller-supplied URLs or shell fragments',()=>{
  assert.deepEqual(parseRequest(cmd),{sha,deployment});
  for(const bad of [cmd+'\n',cmd+'; echo bad',cmd+' https://evil.test',cmd.replace(sha,'main'),cmd.replace(deployment,'https://example.test'),'',null]) assert.throws(()=>parseRequest(bad));
});
test('allow only canonical protected QA origin',()=>{
  assert.ok(sameOrigin(ORIGIN+'/create'));
  for(const bad of [ORIGIN+'.evil.test/create',ORIGIN.replace('https:','http:'),'https://example.test',ORIGIN.replace('https://','https://user@'),ORIGIN+':444','not-a-url']) assert.equal(sameOrigin(bad),false);
});
test('require all approved GitHub workload claims and preview audience',()=>{
  const claims={iss:'https://token.actions.githubusercontent.com',aud:AUDIENCE,repository:REPO,ref:'refs/heads/main',environment:'qa-custom-account',workflow_ref:WORKFLOW,exp:1100};
  assert.doesNotThrow(()=>assertIdentity(claims,1000));
  for(const key of Object.keys(claims)) assert.throws(()=>assertIdentity({...claims,[key]:key==='exp'?1020:'wrong'},1000));
});
test('exact branch and successful Vercel status must agree',()=>{
  const request=parseRequest(cmd),branch={commit:{sha}},status={context:'Vercel',state:'success',target_url:'https://vercel.com/kastnerjons-projects/initial-baseball-web/'+deployment.slice(4)};
  assert.doesNotThrow(()=>assertCandidate(branch,{statuses:[status]},request));
  assert.throws(()=>assertCandidate({commit:{sha:'b'.repeat(40)}},{statuses:[status]},request));
  assert.throws(()=>assertCandidate(branch,{statuses:[{...status,state:'pending'}]},request));
  assert.throws(()=>assertCandidate(branch,{statuses:[{...status,target_url:status.target_url+'other'}]},request));
});
test('workflow retains trusted main owner and credential boundaries',()=>{
  const w=readFileSync(new URL('../../../.github/workflows/qa-hosted-account-candidate.yml',import.meta.url),'utf8');
  for(const required of ["github.ref == 'refs/heads/main'","github.actor_id == '39913552'","github.event.issue.number == 477","github.event.comment.author_association == 'OWNER'","environment: qa-custom-account","persist-credentials: false","group: isolated-qa-custom-account","id-token: write","secrets.QA_CUSTOM_ACCOUNT_SUPABASE_SERVICE_ROLE_KEY"]) assert.ok(w.includes(required),required);
  assert.doesNotMatch(w,/pull_request_target|\n  push:|protection-bypass|dwreeiydvwikpamlokji/);
  assert.equal(w.match(/secrets\./g)?.length,1);
  assert.doesNotMatch(w,/^concurrency:/m,'Skipped issue comments must not contend for QA lock');
  assert.match(w,/^    concurrency:\n      group: isolated-qa-custom-account/m);
});
