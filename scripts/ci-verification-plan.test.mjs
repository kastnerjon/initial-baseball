import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyRawDiff, hasFullMainProof, hasCompletedUiBoundary, selectPlan, main } from './ci-verification-plan.mjs';

const base = 'a'.repeat(40), head = 'b'.repeat(40), checkout = 'c'.repeat(40), tree = 'd'.repeat(40);
const css = 'apps/web/app/daily-refined-gameplay.css';
const row = (path, status = 'M', mode = '100644') => ':100644 ' + mode + ' ' + base + ' ' + head + ' ' + status + '\0' + path + '\0';
const inputs = { event:'pull_request', baseRef:'main', base, head, checkout,
  parents:[base,head], headTree:tree, checkoutTree:tree, rawDiff:row(css), proof:true };

test('known presentation diff, browser assertions and handoff only', () => {
  assert.equal(classifyRawDiff(row(css) + row('apps/web/scripts/qa-default-off-browser.mjs') + row('tasks/todo.md')), 'focused');
  assert.equal(selectPlan(inputs), 'focused');
});
test('known completed UI plus CSS and related tests require the complete web suite', () => {
  const share = 'apps/web/app/components/DailyShareCard.tsx';
  const view = 'apps/web/app/components/GameCompleteView.tsx';
  const comparison = 'apps/web/app/components/DailyNineCompletedComparison.tsx';
  const tests = 'apps/web/app/components/GameCompleteView.test.tsx';
  const rawDiff = row(share) + row(view) + row(comparison) + row(css)
    + row(tests) + row('apps/web/scripts/qa-default-off-browser.mjs');
  assert.equal(classifyRawDiff(rawDiff), 'focused-ui');
  assert.equal(selectPlan({...inputs, rawDiff, uiBoundaryProof:true}), 'focused-ui');
  assert.equal(selectPlan({...inputs, rawDiff}), 'full');
  assert.equal(selectPlan({...inputs, rawDiff, uiBoundaryProof:false}), 'full');
  assert.equal(selectPlan({...inputs, rawDiff, uiBoundaryProof:true, proof:false}), 'full');
  assert.equal(selectPlan({...inputs, rawDiff, uiBoundaryProof:true, forceFull:true}), 'full');
  assert.equal(selectPlan({...inputs, forceFull:true}), 'full');
  assert.equal(classifyRawDiff(row(css)+row(tests)), 'full');
  assert.equal(classifyRawDiff(row(share,'A')), 'full');
  assert.equal(classifyRawDiff(rawDiff+row('apps/web/app/components/ResultsDisclosure.tsx')), 'full');
  assert.equal(classifyRawDiff(rawDiff+row('apps/web/app/useDailyNineCompletedComparison.ts')), 'full');
  assert.equal(main({GITHUB_EVENT_NAME:'pull_request',CI_FORCE_FULL:'true'}),'full');
});

test('completed UI boundary proof preserves imports, share payload, comparison inputs and recovery', () => {
  const root = 'apps/web/app/components/';
  const share = "import {useState} from 'react';\nexport function DailyShareCard(props) {\n  return <pre />;\n  async function copy(): Promise<void> { await clipboard.writeText(text); }\n}";
  const view = "import React from 'react';\nexport function GameCompleteView() {\n const shareCardText = format(text);\n return <div>\n      {performanceLayout ? (<section />) : null}\n      {performanceLayout ? (<Share />) : null}\n    </div>\n  );\n}\n\nexport function DailyActiveHintsRecovery(props) { return <Reset />; }";
  const comparison = "import React from 'react';\nexport function DailyNineCompletedComparison() {\n  const inclusivePercentile = currentPointsV4 ? formatDailyNineCompletedPercentile(state) : null;\n  return <p>note</p>;\n}";
  for (const [name,before,after,unsafe] of [
    ['DailyShareCard.tsx',share,share.replace('<pre />','<section />'),[
      share.replace("from 'react'","from 'other'"),share.replace('writeText(text)','writeText(other)'),
      share.replace('async function copy()', 'async function newCopy()')]],
    ['GameCompleteView.tsx',view,view.replace('<Share />','<Share compact />'),[
      view.replace('format(text)','format(other)'),view.replace('<section />','<Other />'),
      view.replace('<Reset />','<Other />'), view.replace('export function DailyActiveHintsRecovery','const other = 1;\nexport function DailyActiveHintsRecovery')]],
    ['DailyNineCompletedComparison.tsx',comparison,comparison.replace('<p>note</p>','<p />'),[
      comparison.replace("from 'react'","from 'other'"),comparison.replace('formatDailyNineCompletedPercentile(state)','formatDailyNineCompletedPercentile(other)')]],
  ]) {
    assert.equal(hasCompletedUiBoundary(root+name,before,after),true,name);
    assert.equal(hasCompletedUiBoundary(root+name,before,before),true,name);
    for (const changed of unsafe) assert.equal(hasCompletedUiBoundary(root+name,before,changed),false,name);
  }
  assert.equal(hasCompletedUiBoundary(root+'AtBatCard.tsx',share,share),false);
  assert.equal(hasCompletedUiBoundary(root+'DailyShareCard.tsx',null,share),false);
});

test('V4 isolates box score JSX and dedicated display tests from gameplay and authorization', () => {
  const box = 'apps/web/app/components/CompletedBoxScore.tsx';
  const testPath = 'apps/web/app/components/CompletedBoxScore.test.tsx';
  const adapter = 'apps/web/app/components/DailyNineYourNine.tsx';
  const adapterTests = 'apps/web/app/components/DailyNineYourNine.test.tsx';
  const rawDiff = row(box) + row(testPath) + row(css);
  assert.equal(classifyRawDiff(rawDiff), 'focused-ui');
  assert.equal(selectPlan({...inputs, rawDiff, uiBoundaryProof:true}), 'focused-ui');
  assert.equal(selectPlan({...inputs, rawDiff, uiBoundaryProof:false}), 'full');
  assert.equal(selectPlan({...inputs, rawDiff, uiBoundaryProof:true, proof:false}), 'full');
  assert.equal(selectPlan({...inputs, rawDiff, uiBoundaryProof:true, forceFull:true}), 'full');
  for (const diff of [row(testPath), row(css)+row(testPath), rawDiff+row(adapter),
    rawDiff+row(adapterTests), row(box,'A'), row(box,'D'), row(box,'M','100755')]) {
    assert.equal(classifyRawDiff(diff), 'full');
  }
  const source = "import type { JSX } from 'react';\nexport type Row = Readonly<{player:string}>;\nexport function CompletedBoxScore({rows}: {rows:readonly Row[]}): JSX.Element {\n  return (\n    <table>{rows.map(row => <tr><td>{row.player}</td></tr>)}</table>\n  );\n}\n";
  assert.equal(hasCompletedUiBoundary(box, source, source.replace('<table>', '<table className="compact">')),true);
  for (const changed of [
    source.replace("import type", "import"),
    source.replace("player:string", "player:string; answer:string"),
    source.replace("{rows}:","{rows, answers}:"),
    source.replace("  return (", "  fetch('/api/daily');\n  return ("),
    source.replace("  return (", "  return (\n  return ("),
    source+"export const extra = 1;\n",
    source.replace("  );\n}\n","  );\n}\n  );\n}\n"),
  ]) assert.equal(hasCompletedUiBoundary(box,source,changed),false);
});

test('reviewed presentation ownership boundary avoids per-component policy edits', () => {
  const root='apps/web/app/components/presentation/';
  const leaf=root+'ResultSummary.tsx', testPath=root+'ResultSummary.test.tsx';
  const cssPath=root+'ResultSummary.module.css';
  const source="// CI_DISPLAY_ONLY\nimport type { JSX } from 'react';\nexport function ResultSummary({ label }: {label:string}): JSX.Element {\n  return (\n    <p>{label}</p>\n  );\n}\n";
  assert.equal(classifyRawDiff(row(leaf)+row(testPath)+row(cssPath)),'focused-ui');
  assert.equal(classifyRawDiff(row(cssPath)),'focused');
  for(const diff of [row(leaf,'A'),row(leaf,'D'),row(testPath),row(testPath)+row(cssPath),
    row(leaf)+row(root+'Other.test.tsx'),row(leaf)+row('apps/web/app/components/DailyNineYourNine.tsx'),
    row(root+'nested/Other.tsx'),row(root+'index.ts'),row(root+'ResultSummary.css')])
    assert.equal(classifyRawDiff(diff),'full');
  const rendered=source.replace('<p>','<p className="compact">');
  assert.equal(hasCompletedUiBoundary(leaf,source,rendered),true);
  assert.equal(hasCompletedUiBoundary(leaf,source.replace('// CI_DISPLAY_ONLY\n',''),rendered),false);
  assert.equal(hasCompletedUiBoundary(leaf,source,rendered.replace('import type','import')),false);
  assert.equal(hasCompletedUiBoundary(leaf,source,rendered.replace('label:string','label:string; answers:string[]')),false);
  assert.equal(hasCompletedUiBoundary(leaf,source,rendered+'export const sideEffect = 1;\n'),false);
  assert.equal(selectPlan({...inputs,rawDiff:row(leaf),uiBoundaryProof:false}),'full');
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
