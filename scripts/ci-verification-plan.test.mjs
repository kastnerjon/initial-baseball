import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyRawDiff, hasFullMainProof, selectPlan, main } from './ci-verification-plan.mjs';

const base = 'a'.repeat(40), head = 'b'.repeat(40), checkout = 'c'.repeat(40), tree = 'd'.repeat(40);
const css = 'apps/web/app/daily-refined-gameplay.css';
const row = (path, status = 'M', mode = '100644') => ':100644 ' + mode + ' ' + base + ' ' + head + ' ' + status + '\0' + path + '\0';
const inputs = { event:'pull_request', baseRef:'main', base, head, checkout,
  parents:[base,head], headTree:tree, checkoutTree:tree, rawDiff:row(css), proof:true };

test('known presentation diff, browser assertions and handoff only', () => {
  assert.equal(classifyRawDiff(row(css) + row('apps/web/scripts/qa-default-off-browser.mjs') + row('tasks/todo.md')), 'focused');
  assert.equal(selectPlan(inputs), 'focused');
});
test('fail closed on unknown, mixed, added, deleted, renamed, symlink and malformed paths', () => {
  for (const path of ['.github/workflows/ci.yml','scripts/ci-verification-plan.mjs','pnpm-lock.yaml',
    'apps/web/app/components/AtBatCard.tsx','supabase/migrations/new.sql','packages/baseball-data/data/players.json',
    'apps/web/scripts/qa-default-off-browser-safety.mjs','AGENTS.md','apps/web/app/daily-refined-gameplay.css\nfoo']) {
    assert.equal(classifyRawDiff(row(css) + row(path)), 'full', path);
  }
  for (const raw of ['', row(css,'A'),row(css,'D'),row(css,'R100'),row(css,'M','120000'),
    row(css,'M','100755'),row(css).slice(0,-1),row(css)+row(css),row('tasks/todo.md')]) {
    assert.equal(classifyRawDiff(raw),'full');
  }
});
test('full for main, QA, different parents, base drift, missing or stale evidence', () => {
  for (const delta of [{event:'push'},{event:'schedule'},{baseRef:'qa/private-custom'},
    {parents:[head,base]},{parents:[base]},{checkoutTree:base},{proof:false},{proof:undefined},
    {base:'bad'},{checkout:''},{rawDiff:row(css)+row('package.json')}]) {
    assert.equal(selectPlan({...inputs,...delta}),'full');
  }
  assert.equal(main({GITHUB_EVENT_NAME:'push'}),'full');
  assert.equal(main({GITHUB_EVENT_NAME:'pull_request',CI_BASE_REF:'main'}),'full');
});
const names = [
  'Test actual original-primary sealing migration in a fresh native PostgreSQL cluster',
  'Run pnpm test','Generate current baseball data audit','Generate canonical identity candidates from reviewed Chadwick revision',
  'Exhaustively QA canonical season cards','Verify canonical runtime consumer and representative records',
  'Exhaustively verify canonical Custom Lineup issuance compatibility','Verify production package build order',
  'Verify 15 private editions and recovery in disposable PostgreSQL','Build isolated editor QA and verify the compiled route inventory',
  'Build isolated batch ingress QA and verify the compiled route inventory','Verify default-OFF production-built routes in native Chromium',
  'Verify featured navigation in native Chromium','Verify competitive Daily response-loss recovery in real WebKit',
];
const run = {id:7,run_attempt:1,head_sha:base,head_branch:'main',event:'push',path:'.github/workflows/ci.yml',status:'completed',conclusion:'success'};
const job = {name:'test',run_id:7,head_sha:base,status:'completed',conclusion:'success',
  steps:names.map(name=>({name,status:'completed',conclusion:'success'}))};
test('only successful full main push exact SHA and complete required steps certify reuse', () => {
  assert.equal(hasFullMainProof(run,[job],base),true);
  for (const delta of [{head_sha:head},{head_branch:'feature'},{event:'pull_request'},{conclusion:'failure'},{path:'.github/workflows/other.yml'},{run_attempt:0}])
    assert.equal(hasFullMainProof({...run,...delta},[job],base),false);
  for (const delta of [{head_sha:head},{run_id:8},{conclusion:'cancelled'},
    {steps:job.steps.slice(1)},{steps:[{...job.steps[0],conclusion:'skipped'},...job.steps.slice(1)]}])
    assert.equal(hasFullMainProof(run,[{...job,...delta}],base),false);
  assert.equal(hasFullMainProof(run,[],base),false);
  assert.equal(hasFullMainProof(run,[job,job],base),false);
});
