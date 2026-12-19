import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Narrow first rollout: known presentation surfaces and their existing browser
// checks. Any new/renamed/deleted file, mode change, unknown path, dependency,
// CI policy, safety harness or product/runtime code requires the full suite.
const CSS = new Set([
  'apps/web/app/daily-refined-gameplay.css',
  'apps/web/app/daily-your-nine.css',
]);
const ASSOCIATED = new Set([
  'apps/web/scripts/qa-default-off-browser.mjs',
  'apps/web/scripts/qa-featured-navigation-browser.mjs',
  'docs/product/daily-inning-blueprint.md',
  'docs/START-HERE.md',
  'tasks/todo.md',
]);
const SHA = /^[0-9a-f]{40}$/;
const FULL_STEPS = [
  'Test actual original-primary sealing migration in a fresh native PostgreSQL cluster',
  'Run pnpm test',
  'Generate current baseball data audit',
  'Generate canonical identity candidates from reviewed Chadwick revision',
  'Exhaustively QA canonical season cards',
  'Verify canonical runtime consumer and representative records',
  'Exhaustively verify canonical Custom Lineup issuance compatibility',
  'Verify production package build order',
  'Verify 15 private editions and recovery in disposable PostgreSQL',
  'Build isolated editor QA and verify the compiled route inventory',
  'Build isolated batch ingress QA and verify the compiled route inventory',
  'Verify default-OFF production-built routes in native Chromium',
  'Verify featured navigation in native Chromium',
  'Verify competitive Daily response-loss recovery in real WebKit',
];

export function classifyRawDiff(raw) {
  if (typeof raw !== 'string' || !raw.endsWith('\0')) return 'full';
  const records = raw.slice(0, -1).split('\0');
  if (!records.length || records.length % 2 !== 0) return 'full';
  let visual = false;
  const seen = new Set();
  for (let i = 0; i < records.length; i += 2) {
    const [meta, path] = records.slice(i, i + 2);
    if (!/^:100644 100644 [0-9a-f]{40} [0-9a-f]{40} M$/.test(meta)
        || seen.has(path) || (!CSS.has(path) && !ASSOCIATED.has(path))) return 'full';
    seen.add(path);
    if (CSS.has(path)) visual = true;
  }
  return visual ? 'focused' : 'full';
}

export function hasFullMainProof(run, jobs, base) {
  if (!run || run.head_sha !== base || run.head_branch !== 'main'
      || run.event !== 'push' || run.path !== '.github/workflows/ci.yml'
      || run.status !== 'completed' || run.conclusion !== 'success'
      || !Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt)
      || run.run_attempt < 1 || !Array.isArray(jobs)) return false;
  const candidates = jobs.filter(j => j.name === 'test');
  if (candidates.length !== 1) return false;
  const job = candidates[0];
  return job.head_sha === base && job.run_id === run.id
    && job.status === 'completed' && job.conclusion === 'success'
    && Array.isArray(job.steps) && job.steps.length > 0
    && job.steps.every(s => s.status === 'completed' && s.conclusion === 'success')
    && FULL_STEPS.every(name => job.steps.some(s => s.name === name));
}

export function selectPlan({ event, baseRef, base, head, checkout, parents, headTree, checkoutTree, rawDiff, proof }) {
  if (event !== 'pull_request' || baseRef !== 'main' || !SHA.test(base ?? '')
      || !SHA.test(head ?? '') || !SHA.test(checkout ?? '')
      || !Array.isArray(parents) || parents.length !== 2
      || parents[0] !== base || parents[1] !== head
      || !SHA.test(headTree ?? '') || headTree !== checkoutTree
      || classifyRawDiff(rawDiff) !== 'focused' || proof !== true) return 'full';
  return 'focused';
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', timeout: 15000, maxBuffer: 8 * 1024 * 1024 });
}

function api(path) {
  return JSON.parse(execFileSync('gh', ['api', path], {
    encoding: 'utf8', timeout: 12000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
  }));
}

export function main(env = process.env) {
  const { GITHUB_EVENT_NAME: event, CI_BASE_REF: baseRef, CI_BASE_SHA: base,
    CI_HEAD_SHA: head, GITHUB_REPOSITORY: repository } = env;
  if (event !== 'pull_request' || baseRef !== 'main' || !SHA.test(base ?? '')
      || !SHA.test(head ?? '') || !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository ?? '')) return 'full';
  try {
    const checkout = git('rev-parse', 'HEAD').trim();
    const parents = git('rev-list', '--parents', '-n', '1', checkout).trim().split(' ').slice(1);
    const headTree = git('rev-parse', head + '^{tree}').trim();
    const checkoutTree = git('rev-parse', 'HEAD^{tree}').trim();
    // --no-renames exposes both sides; --no-abbrev and NUL separators prevent
    // abbreviated hashes or unusual filenames from entering the allowlist.
    const rawDiff = git('diff', '--raw', '-z', '--no-abbrev', '--no-renames', base, checkout);
    const inputs = {event, baseRef, base, head, checkout, parents, headTree, checkoutTree, rawDiff};
    if (selectPlan({...inputs, proof:true}) !== 'focused') return 'full';
    const root = 'repos/' + repository + '/actions/';
    const response = api(root + 'workflows/ci.yml/runs?event=push&branch=main&status=success&head_sha=' + base + '&per_page=10');
    const runs = Array.isArray(response.workflow_runs) ? response.workflow_runs : [];
    for (const run of runs) {
      if (!Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt)
          || run.run_attempt < 1 || run.head_sha !== base) continue;
      const result = api(root + 'runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
      if (hasFullMainProof(run, result.jobs, base)) {
        console.error('Focused verification: exact full main baseline run ' + run.id + ', attempt ' + run.run_attempt);
        return selectPlan({...inputs, proof:true});
      }
    }
  } catch {
    // No credential, API response, path content or error is printed.
    console.error('Verification evidence unavailable; running full suite.');
  }
  return 'full';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(main() + '\n');
}
