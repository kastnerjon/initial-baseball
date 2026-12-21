import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { hasFullParallelProof } from './ci-verification-topology.mjs';

// Known presentation surfaces only. Component changes require the complete
// web test suite and conservative source-boundary evidence. Unknown paths,
// changed gate/tooling inputs, modes, additions and deletions remain full.
const CSS = new Set([
  'apps/web/app/daily-refined-gameplay.css',
  'apps/web/app/daily-your-nine.css',
]);
const COMPLETED_UI = new Set([
  'apps/web/app/components/DailyShareCard.tsx',
  'apps/web/app/components/GameCompleteView.tsx',
  'apps/web/app/components/DailyNineCompletedComparison.tsx',
  'apps/web/app/components/CompletedBoxScore.tsx',
]);
const UI_TESTS = new Set([
  'apps/web/app/components/GameCompleteView.test.tsx',
  'apps/web/app/components/CompletedBoxScore.test.tsx',
]);
const ASSOCIATED = new Set([
  ...UI_TESTS,
  'apps/web/scripts/qa-default-off-browser.mjs',
  'apps/web/scripts/qa-featured-navigation-browser.mjs',
  'docs/product/daily-inning-blueprint.md',
  'docs/START-HERE.md',
  'tasks/todo.md',
]);
// New display-only leaves opt in at their first full-reviewed introduction.
// Only an existing regular file under this reserved ownership boundary can
// qualify. The trusted base must already contain the reviewed pure contract.
const PRESENTATION_DIR = 'apps/web/app/components/presentation/';
const presentationComponent = path => path.startsWith(PRESENTATION_DIR)
  && /^[A-Z][A-Za-z0-9]*\.tsx$/.test(path.slice(PRESENTATION_DIR.length));
const presentationTest = path => path.startsWith(PRESENTATION_DIR)
  && /^[A-Z][A-Za-z0-9]*\.test\.tsx$/.test(path.slice(PRESENTATION_DIR.length));
const presentationCss = path => path.startsWith(PRESENTATION_DIR)
  && /^[A-Z][A-Za-z0-9]*\.module\.css$/.test(path.slice(PRESENTATION_DIR.length));
const isCompletedUi = path => COMPLETED_UI.has(path) || presentationComponent(path);
const isCss = path => CSS.has(path) || presentationCss(path);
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
  let visual = false, ui = false, uiTest = false;
  const seen = new Set();
  const displayTests = [];
  for (let i = 0; i < records.length; i += 2) {
    const [meta, path] = records.slice(i, i + 2);
    if (!/^:100644 100644 [0-9a-f]{40} [0-9a-f]{40} M$/.test(meta)
        || seen.has(path) || (!isCss(path) && !isCompletedUi(path) && !ASSOCIATED.has(path) && !presentationTest(path))) return 'full';
    seen.add(path);
    if (isCss(path)) visual = true;
    if (isCompletedUi(path)) ui = true;
    if (UI_TESTS.has(path) || presentationTest(path)) uiTest = true;
    if (presentationTest(path)) displayTests.push(path);
  }
  if (displayTests.some(path => !seen.has(path.replace(/\.test\.tsx$/, '.tsx')))) return 'full';
  // Changed component assertions must run even when combined with CSS.
  return ui ? 'focused-ui' : uiTest ? 'full' : visual ? 'focused' : 'full';
}

export function hasFullMainProof(run, jobs, base) {
  if (!run || run.head_sha !== base || run.head_branch !== 'main'
      || run.event !== 'push' || run.path !== '.github/workflows/ci.yml'
      || run.status !== 'completed' || run.conclusion !== 'success'
      || !Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt)
      || run.run_attempt < 1 || !Array.isArray(jobs)) return false;
  if (jobs.some(j => ['verification-plan','package-checks','runtime-checks'].includes(j.name)))
    return hasFullParallelProof(run,jobs,base);
  const candidates = jobs.filter(j => j.name === 'test');
  if (candidates.length !== 1) return false;
  const job = candidates[0];
  return job.head_sha === base && job.run_id === run.id
    && job.status === 'completed' && job.conclusion === 'success'
    && Array.isArray(job.steps) && job.steps.length > 0
    && job.steps.every(s => s.status === 'completed' && s.conclusion === 'success')
    && FULL_STEPS.every(name => job.steps.some(s => s.name === name));
}

// This is deliberately conservative, not a semantic proof. Preserve imports,
// existing data construction/recovery, and clipboard handler; independent
// review still evaluates privacy, authority, interaction and test adequacy.
function splitOnce(source, marker) {
  const first = source.indexOf(marker);
  // Advance by one character, not marker.length: adjacent markers can
  // share a newline and must still count as ambiguous.
  if (first < 0 || source.indexOf(marker, first + 1) !== -1) return null;
  return [source.slice(0, first), source.slice(first + marker.length)];
}
function unchangedSide(before, after, marker, side) {
  const a = splitOnce(before, marker), b = splitOnce(after, marker);
  return a !== null && b !== null && a[side] === b[side];
}
export function hasCompletedUiBoundary(path, before, after) {
  if (!isCompletedUi(path) || typeof before !== 'string' || typeof after !== 'string') return false;
  if (presentationComponent(path) && !before.startsWith("// CI_DISPLAY_ONLY\nimport type { JSX } from 'react';\n")) return false;
  if (before === after) return true;
  if (path.endsWith('/CompletedBoxScore.tsx') || presentationComponent(path)) {
    // Only the existing JSX return is eligible. Keep the type-only imports,
    // display model and function signature fixed. The upstream authorization
    // adapter and its integration tests are intentionally not allowlisted.
    const marker = '\n  return (\n';
    const ending = '\n  );\n}\n';
    const a = splitOnce(before, marker), b = splitOnce(after, marker);
    return a !== null && b !== null && a[0] === b[0]
      && a[1].endsWith(ending) && b[1].endsWith(ending)
      && splitOnce(a[1], ending) !== null && splitOnce(b[1], ending) !== null;
  }
  if (path.endsWith('/DailyShareCard.tsx')) {
    return unchangedSide(before, after, 'export function DailyShareCard(', 0)
      && unchangedSide(before, after, '  async function copy(): Promise<void> {', 1);
  }
  if (path.endsWith('/GameCompleteView.tsx')) {
    // Only the final share rendering branch is eligible: do not skip full
    // tests for changed comparison/scorecard/eligibility or recovery logic.
    const marker = '      {performanceLayout ? (';
    const a = before.split(marker), b = after.split(marker);
    return a.length === 3 && b.length === 3 && a[0] === b[0] && a[1] === b[1]
      && unchangedSide(before, after, '\n    </div>\n  );\n}\n\nexport function DailyActiveHintsRecovery(', 1);
  }
  return unchangedSide(before, after, "  const inclusivePercentile = currentPointsV4 ? formatDailyNineCompletedPercentile(state) : null;\n", 0);
}

export function selectPlan({ event, baseRef, base, head, checkout, parents, headTree, checkoutTree, rawDiff, proof, uiBoundaryProof, forceFull = false }) {
  if (event !== 'pull_request' || baseRef !== 'main' || !SHA.test(base ?? '')
      || !SHA.test(head ?? '') || !SHA.test(checkout ?? '')
      || !Array.isArray(parents) || parents.length !== 2
      || parents[0] !== base || parents[1] !== head
      || !SHA.test(headTree ?? '') || headTree !== checkoutTree
      || forceFull || proof !== true) return 'full';
  const plan = classifyRawDiff(rawDiff);
  return plan === 'focused-ui' && uiBoundaryProof !== true ? 'full' : plan;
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
  if (env.CI_FORCE_FULL === 'true' || event !== 'pull_request' || baseRef !== 'main' || !SHA.test(base ?? '')
      || !SHA.test(head ?? '') || !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository ?? '')) return 'full';
  try {
    const checkout = git('rev-parse', 'HEAD').trim();
    const parents = git('rev-list', '--parents', '-n', '1', checkout).trim().split(' ').slice(1);
    const headTree = git('rev-parse', head + '^{tree}').trim();
    const checkoutTree = git('rev-parse', 'HEAD^{tree}').trim();
    // --no-renames exposes both sides; --no-abbrev and NUL separators prevent
    // abbreviated hashes or unusual filenames from entering the allowlist.
    const rawDiff = git('diff', '--raw', '-z', '--no-abbrev', '--no-renames', base, checkout);
    const candidate = classifyRawDiff(rawDiff);
    const changedUi = rawDiff.slice(0, -1).split('\0').filter((_,i) => i % 2 === 1).filter(isCompletedUi);
    const uiBoundaryProof = candidate === 'focused-ui' && changedUi.length > 0 && changedUi.every(path =>
      hasCompletedUiBoundary(path, git('show', base + ':' + path), git('show', checkout + ':' + path)));
    const inputs = {event, baseRef, base, head, checkout, parents, headTree, checkoutTree, rawDiff, uiBoundaryProof};
    if (selectPlan({...inputs, proof:true}) === 'full') return 'full';
    const root = 'repos/' + repository + '/actions/';
    const response = api(root + 'workflows/ci.yml/runs?event=push&branch=main&status=success&head_sha=' + base + '&per_page=10');
    const runs = Array.isArray(response.workflow_runs) ? response.workflow_runs : [];
    for (const run of runs) {
      if (!Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt)
          || run.run_attempt < 1 || run.head_sha !== base) continue;
      const result = api(root + 'runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs?per_page=100');
      if (hasFullMainProof(run, result.jobs, base)) {
        console.error(candidate + ' verification: exact full main baseline run ' + run.id + ', attempt ' + run.run_attempt);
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
