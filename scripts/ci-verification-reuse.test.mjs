import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mayReuseMetadata, findReusableRun } from './ci-verification-reuse.mjs';
import { hasExactOriginalPrProof, originalEvidenceName, requiredFullLanes, verifyRequiredLanes } from './ci-verification-topology.mjs';

const base='a'.repeat(40),head='b'.repeat(40),tree='c'.repeat(40);
const metadata = {event:'pull_request',action:'edited',baseRef:'main',base,head,tree,headTree:tree,parents:[base,head],policyUnchanged:true};
const request = {repository:'owner/repo',number:12,base,head,tree,plan:'full',currentRun:44};
const run = {id:42,run_attempt:1,head_sha:head,event:'pull_request',path:'.github/workflows/ci.yml',
  status:'completed',conclusion:'success',head_repository:{full_name:'owner/repo'},
  pull_requests:[{number:12,base:{ref:'main',sha:base},head:{sha:head}}]};
const jobs = Object.entries(requiredFullLanes()).map(([name, steps]) => ({
  name,head_sha:head,run_id:42,status:'completed',conclusion:'success',
  steps:[...steps,...(name==='test'?[originalEvidenceName('full',base,head,tree)]:[])].map(name=>({name,status:'completed',conclusion:'success'})),
}));

test('metadata reuse only after an edited PR with exact parents/tree and unchanged policy',()=>{
  assert.equal(mayReuseMetadata(metadata),true);
  for(const delta of [{event:'push'},{action:'synchronize'},{baseRef:'qa'},{headTree:base},
    {parents:[head,base]},{parents:[base]},{policyUnchanged:false},{tree:'bad'}]){
    assert.equal(mayReuseMetadata({...metadata,...delta}),false);
  }
  assert.equal(findReusableRun({GITHUB_EVENT_NAME:'push'}),'');
});

test('exact original successful full PR proof can satisfy narrower scope but never stale or chained proof',()=>{
  for(const plan of ['full','focused','focused-ui'])
    assert.equal(hasExactOriginalPrProof(run,jobs,{...request,plan}),true);
  for(const delta of [{base:head},{head:base},{tree:head},{number:13},{currentRun:42},{repository:'other/repo'}])
    assert.equal(hasExactOriginalPrProof(run,jobs,{...request,...delta}),false);
  for(const delta of [{head_sha:base},{event:'push'},{conclusion:'failure'},{run_attempt:0},{pull_requests:[]}])
    assert.equal(hasExactOriginalPrProof({...run,...delta},jobs,request),false);
  for(const delta of [{conclusion:'skipped'},{run_id:99},{head_sha:base},{steps:[]}])
    assert.equal(hasExactOriginalPrProof(run,jobs.map(j=>j.name==='package-checks'?{...j,...delta}:j),request),false);
  const reused=jobs.map(j=>j.name==='test'?{...j,steps:j.steps.map(s=>s.name.startsWith('Record original')?{...s,name:s.name.replace('original','reuse')}:s)}:j);
  assert.equal(hasExactOriginalPrProof(run,reused,request),false);
});

test('focused CSS proof cannot satisfy UI or full escalation, and skipped work must be exactly the permitted scope',()=>{
  const skip = new Set([
    'Run pnpm test','Test actual original-primary sealing migration in a fresh native PostgreSQL cluster',
    'Generate current baseball data audit','Upload current baseball data audit',
    'Generate canonical identity candidates from reviewed Chadwick revision','Verify generated identities match reviewed snapshot',
    'Upload canonical identity candidates','Exhaustively QA canonical season cards',
    'Verify canonical runtime consumer and representative records','Exhaustively verify canonical Custom Lineup issuance compatibility',
    'Verify 15 private editions and recovery in disposable PostgreSQL','Build isolated editor QA and verify the compiled route inventory',
    'Build isolated batch ingress QA and verify the compiled route inventory',
  ]);
  const css=jobs.map(j=>({...j,steps:j.steps.map(s=>({...s,name:s.name.startsWith('Record original')?originalEvidenceName('focused',base,head,tree):s.name,
    conclusion:skip.has(s.name)?'skipped':'success'}))}));
  assert.equal(hasExactOriginalPrProof(run,css,{...request,plan:'focused'}),true);
  assert.equal(hasExactOriginalPrProof(run,css,request),false);
  assert.equal(hasExactOriginalPrProof(run,css,{...request,plan:'focused-ui'}),false);
  const ui=css.map(j=>({...j,steps:j.steps.map(s=>({...s,name:s.name.startsWith('Record original')?originalEvidenceName('focused-ui',base,head,tree):s.name,
    conclusion:s.name==='Run pnpm test'?'success':s.conclusion}))}));
  assert.equal(hasExactOriginalPrProof(run,ui,{...request,plan:'focused-ui'}),true);
  assert.equal(hasExactOriginalPrProof(run,ui,request),false);
});

test('aggregate accepts skipped lanes only with a positive original proof ID and successful plan',()=>{
  const reuse={plan:'focused-ui',planResult:'success',packageResult:'skipped',runtimeResult:'skipped',source:'reuse',proofRun:'42'};
  assert.equal(verifyRequiredLanes(reuse),true);
  for(const delta of [{source:'original'},{proofRun:''},{proofRun:'0'},{planResult:'failure'},{packageResult:'failure'},{runtimeResult:'success'}])
    assert.equal(verifyRequiredLanes({...reuse,...delta}),false);
});

test('cached runtime evidence must be explicit, complete and cannot certify full CI',()=>{
  const fullOnly = new Set([
    'Test actual original-primary sealing migration in a fresh native PostgreSQL cluster',
    'Generate current baseball data audit','Upload current baseball data audit',
    'Generate canonical identity candidates from reviewed Chadwick revision','Verify generated identities match reviewed snapshot',
    'Upload canonical identity candidates','Exhaustively QA canonical season cards',
    'Verify canonical runtime consumer and representative records','Exhaustively verify canonical Custom Lineup issuance compatibility',
    'Verify 15 private editions and recovery in disposable PostgreSQL','Build isolated editor QA and verify the compiled route inventory',
    'Build isolated batch ingress QA and verify the compiled route inventory',
  ]);
  const cached = new Set([
    'Generate Lahman-first canonical universe','Generate canonical Lahman season facts',
    'Generate canonical player-season aggregates','Generate canonical season cards',
    'Generate canonical career aggregates','Generate canonical career cards',
    'Generate canonical season enrichment','Generate canonical career enrichment',
    'Generate canonical runtime payload','Upload canonical baseball data pipeline',
  ]);
  const hit=jobs.map(j=>({...j,steps:j.steps.map(s=>({...s,
    name:s.name.startsWith('Record original')?originalEvidenceName('focused-ui',base,head,tree):
      s.name==='Record runtime-data evidence fresh'?'Record runtime-data evidence exact-main':s.name,
    conclusion:fullOnly.has(s.name)||cached.has(s.name)?'skipped':'success'}))}));
  assert.equal(hasExactOriginalPrProof(run,hit,{...request,plan:'focused-ui'}),true);
  assert.equal(hasExactOriginalPrProof(run,hit,request),false);
  const missing=hit.map(j=>({...j,steps:j.steps.filter(s=>s.name!=='Record runtime-data evidence exact-main')}));
  assert.equal(hasExactOriginalPrProof(run,missing,{...request,plan:'focused-ui'}),false);
  const fake=hit.map(j=>({...j,steps:j.steps.map(s=>s.name==='Record runtime-data evidence exact-main'?{...s,name:'Record runtime-data evidence fresh'}:s)}));
  assert.equal(hasExactOriginalPrProof(run,fake,{...request,plan:'focused-ui'}),false);
});
