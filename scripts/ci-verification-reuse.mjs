import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { hasExactOriginalPrProof } from './ci-verification-topology.mjs';

const SHA = /^[0-9a-f]{40}$/;
function git(...args) {
  return execFileSync('git', args, {encoding:'utf8', timeout:10000, maxBuffer:4*1024*1024});
}
function api(path) {
  return JSON.parse(execFileSync('gh',['api',path],
    {encoding:'utf8',timeout:12000,maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']}));
}

export function mayReuseMetadata({event,action,baseRef,base,head,tree,headTree,parents,policyUnchanged}) {
  return event === 'pull_request' && action === 'edited' && baseRef === 'main'
    && [base,head,tree].every(sha => SHA.test(sha ?? '')) && headTree === tree
    && Array.isArray(parents) && parents.length === 2 && parents[0] === base && parents[1] === head
    && policyUnchanged === true;
}

// Execute only from the trusted current base; reuse an original successful run
// with exact base/head/tree and compatible scope. Never chain reuse or trust
// author metadata, artifacts, a skipped check, or a stale/failing run.
export function findReusableRun(env = process.env) {
  const {GITHUB_EVENT_NAME:event, CI_PR_ACTION:action, CI_BASE_REF:baseRef,
    CI_BASE_SHA:base, CI_HEAD_SHA:head, CI_CURRENT_TREE:tree, CI_PLAN:plan,
    GITHUB_REPOSITORY:repository} = env;
  const number = Number(env.CI_PR_NUMBER), currentRun = Number(env.GITHUB_RUN_ID);
  if (event !== 'pull_request' || action !== 'edited' || baseRef !== 'main'
      || !SHA.test(base ?? '') || !SHA.test(head ?? '') || !SHA.test(tree ?? '')
      || !['full','focused','focused-ui'].includes(plan)
      || !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository ?? '')
      || !Number.isSafeInteger(number) || number < 1 || !Number.isSafeInteger(currentRun) || currentRun < 1) return '';
  try {
    const actualTree = git('rev-parse','HEAD^{tree}').trim();
    const headTree = git('rev-parse',head+'^{tree}').trim();
    const parents = git('rev-list','--parents','-n','1','HEAD').trim().split(' ').slice(1);
    const policyUnchanged = git('diff','--name-only',base,'HEAD','--','.github/workflows/',
      'scripts/ci-verification-plan.mjs','scripts/ci-verification-topology.mjs',
      'scripts/ci-verification-reuse.mjs','scripts/ci-verification-timing.mjs').trim() === '';
    if (actualTree !== tree || !mayReuseMetadata({event,action,baseRef,base,head,tree,headTree,parents,policyUnchanged})) return '';
    const root = 'repos/'+repository+'/actions/';
    const result = api(root+'workflows/ci.yml/runs?event=pull_request&status=success&head_sha='+head+'&per_page=20');
    for (const run of Array.isArray(result.workflow_runs) ? result.workflow_runs : []) {
      if (!Number.isSafeInteger(run.id) || run.id >= currentRun || !Number.isSafeInteger(run.run_attempt)
          || run.run_attempt < 1 || run.head_sha !== head) continue;
      const response = api(root+'runs/'+run.id+'/attempts/'+run.run_attempt+'/jobs?per_page=100');
      if (hasExactOriginalPrProof(run,response.jobs,{repository,number,base,head,tree,plan,currentRun})) return String(run.id);
    }
  } catch {
    console.error('Exact prior PR evidence unavailable; executing selected checks.');
  }
  return '';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(findReusableRun()+'\n');
