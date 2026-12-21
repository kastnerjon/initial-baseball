import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasFullParallelProof, requiredFullLanes, verifyRequiredLanes } from './ci-verification-topology.mjs';

const base = 'a'.repeat(40);
const run = { id: 42, run_attempt: 1, head_sha: base, head_branch: 'main', event: 'push',
  path: '.github/workflows/ci.yml', status: 'completed', conclusion: 'success' };
const jobs = Object.entries(requiredFullLanes()).map(([name, required]) => ({
  name, head_sha: base, run_id: run.id, status: 'completed', conclusion: 'success',
  steps: required.map(name => ({ name, status: 'completed', conclusion: 'success' })),
}));

test('aggregate requires every lane and a recognized plan', () => {
  const success = { plan: 'full', planResult: 'success', packageResult: 'success', runtimeResult: 'success' };
  for (const plan of ['full','focused','focused-ui']) assert.equal(verifyRequiredLanes({...success,plan}),true);
  for (const field of ['planResult','packageResult','runtimeResult']) {
    for (const result of ['failure','cancelled','skipped','',undefined]) {
      assert.equal(verifyRequiredLanes({...success,[field]:result}),false);
    }
  }
  for (const plan of ['','reuse','unknown',undefined]) assert.equal(verifyRequiredLanes({...success,plan}),false);
});

test('full baseline requires every exact-run lane and every required step', () => {
  assert.equal(hasFullParallelProof(run,jobs,base),true);
  for (const change of [{head_sha:'b'.repeat(40)},{head_branch:'qa'},{event:'pull_request'},
    {path:'.github/workflows/other.yml'},{conclusion:'failure'},{run_attempt:0}]) {
    assert.equal(hasFullParallelProof({...run,...change},jobs,base),false);
  }
  for (let i=0;i<jobs.length;i++) {
    const job=jobs[i];
    assert.equal(hasFullParallelProof(run,jobs.filter((_,j)=>j!==i),base),false);
    assert.equal(hasFullParallelProof(run,[...jobs,job],base),false);
    for (const change of [{head_sha:'b'.repeat(40)},{run_id:99},{conclusion:'cancelled'},
      {steps:job.steps.slice(1)},{steps:[...job.steps,job.steps[0]]},
      {steps:[{...job.steps[0],conclusion:'skipped'},...job.steps.slice(1)]}]) {
      assert.equal(hasFullParallelProof(run,jobs.map((x,j)=>j===i?{...x,...change}:x),base),false);
    }
  }
  assert.equal(hasFullParallelProof(run,jobs,'bad'),false);
});
