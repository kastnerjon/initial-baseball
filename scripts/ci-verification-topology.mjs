import { pathToFileURL } from 'node:url';

const PLANS = new Set(['full', 'focused', 'focused-ui']);
const SHA = /^[0-9a-f]{40}$/;

// Keep full main-push evidence tied to the actual successful steps in each
// lane, not merely the aggregate status or a successful focused PR.
const FULL_LANES = Object.freeze({
  'verification-plan': [
    'Test verification classifier',
    'Test parallel verification proof and gate',
    'Test exact-run metadata evidence',
    'Test canonical data evidence and archive safety',
    'Determine verification scope from trusted base',
  ],
  'package-checks': [
    'Test actual original-primary sealing migration in a fresh native PostgreSQL cluster',
    'Run pnpm typecheck',
    'Run pnpm test',
    'Isolated QA readiness evaluator tests',
    'Verify isolated Custom QA startup and loopback-origin guards',
    'Verify isolated QA account journey safety and browser runner syntax',
    'Verify credential isolation and syntax of default-OFF browser smoke',
    'Run pnpm check:file-sizes',
  ],
  'runtime-checks': [
    'Prepare runtime workspace dependencies',
    'Generate current baseball data audit',
    'Upload current baseball data audit',
    'Generate canonical identity candidates from reviewed Chadwick revision',
    'Verify generated identities match reviewed snapshot',
    'Upload canonical identity candidates',
    'Materialize reviewed identity snapshot for runtime pipeline',
    'Restore exact-main canonical data or regenerate',
    'Record runtime-data evidence fresh',
    'Generate Lahman-first canonical universe',
    'Generate canonical Lahman season facts',
    'Generate canonical player-season aggregates',
    'Generate canonical season cards',
    'Exhaustively QA canonical season cards',
    'Generate canonical career aggregates',
    'Generate canonical career cards',
    'Generate canonical season enrichment',
    'Generate canonical career enrichment',
    'Generate canonical runtime payload',
    'Verify canonical runtime consumer and representative records',
    'Exhaustively verify canonical Custom Lineup issuance compatibility',
    'Upload canonical baseball data pipeline',
    'Verify production package build order',
    'Verify 15 private editions and recovery in disposable PostgreSQL',
    'Build isolated editor QA and verify the compiled route inventory',
    'Build isolated batch ingress QA and verify the compiled route inventory',
    'Install pinned QA-only Chromium and WebKit for browser smoke',
    'Verify default-OFF production-built routes in native Chromium',
    'Verify featured navigation in native Chromium',
    'Verify OAuth consent native form Origin and referrer privacy in Chromium and WebKit',
    'Verify mounted secondary Daily hint progression and restoration',
    'Verify official Daily edition browser persistence isolation',
    'Verify competitive Daily response-loss recovery in real Chromium',
    'Verify competitive Daily response-loss recovery in real WebKit',
    'Verify Custom completion display component with simulated HTTP in Chromium',
    'Verify mounted My Creations pagination and account switching in Chromium',
    'Verify public Custom creator interaction in native Chromium',
  ],
  test: ['Verify required verification lanes', 'Summarize CI timing'],
});

export function requiredFullLanes() {
  return Object.fromEntries(Object.entries(FULL_LANES).map(([name, steps]) => [name, [...steps]]));
}

export function verifyRequiredLanes({ plan, planResult, packageResult, runtimeResult, source = 'original', proofRun = '' }) {
  if (!PLANS.has(plan) || planResult !== 'success') return false;
  if (source === 'original') return proofRun === '' && packageResult === 'success' && runtimeResult === 'success';
  return source === 'reuse' && /^[1-9][0-9]*$/.test(proofRun)
    && packageResult === 'skipped' && runtimeResult === 'skipped';
}

const FULL_ONLY = new Set([
  'Test actual original-primary sealing migration in a fresh native PostgreSQL cluster',
  'Generate current baseball data audit',
  'Upload current baseball data audit',
  'Generate canonical identity candidates from reviewed Chadwick revision',
  'Verify generated identities match reviewed snapshot',
  'Upload canonical identity candidates',
  'Exhaustively QA canonical season cards',
  'Verify canonical runtime consumer and representative records',
  'Exhaustively verify canonical Custom Lineup issuance compatibility',
  'Verify 15 private editions and recovery in disposable PostgreSQL',
  'Build isolated editor QA and verify the compiled route inventory',
  'Build isolated batch ingress QA and verify the compiled route inventory',
]);

const CACHEABLE = new Set([
  'Generate Lahman-first canonical universe',
  'Generate canonical Lahman season facts',
  'Generate canonical player-season aggregates',
  'Generate canonical season cards',
  'Generate canonical career aggregates',
  'Generate canonical career cards',
  'Generate canonical season enrichment',
  'Generate canonical career enrichment',
  'Generate canonical runtime payload',
  'Upload canonical baseball data pipeline',
]);

export function originalEvidenceName(plan, base, head, tree) {
  return 'Record original verification ' + [plan, base, head, tree].join(' ');
}

export function hasExactOriginalPrProof(run, jobs, { repository, number, base, head, tree, plan, currentRun }) {
  if (!PLANS.has(plan) || ![base,head,tree].every(sha => SHA.test(sha ?? ''))
      || !Number.isSafeInteger(number) || number < 1 || !Number.isSafeInteger(currentRun)
      || !run || run.head_sha !== head || run.event !== 'pull_request'
      || run.path !== '.github/workflows/ci.yml' || run.head_repository?.full_name !== repository
      || run.status !== 'completed' || run.conclusion !== 'success'
      || !Number.isSafeInteger(run.id) || run.id < 1 || run.id >= currentRun
      || !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1
      || !Array.isArray(run.pull_requests) || !run.pull_requests.some(pr =>
        pr.number === number && pr.base?.ref === 'main' && pr.base?.sha === base && pr.head?.sha === head)
      || !Array.isArray(jobs)) return false;
  // A full original run may satisfy a narrower request. A reused run or a
  // weaker previous plan never satisfies the current required scope.
  return (plan === 'full' ? ['full'] : [plan,'full']).some(previousPlan =>
    Object.entries(FULL_LANES).every(([name, required]) => {
      const matching = jobs.filter(job => job.name === name);
      if (matching.length !== 1) return false;
      const job = matching[0];
      if (job.head_sha !== head || job.run_id !== run.id || job.status !== 'completed'
          || job.conclusion !== 'success' || !Array.isArray(job.steps)) return false;
      const cacheHit = name === 'runtime-checks' && job.steps.some(s => s.name === 'Record runtime-data evidence exact-main');
      if (cacheHit && previousPlan === 'full') return false;
      if (name === 'runtime-checks' && job.steps.filter(s => s.name.startsWith('Record runtime-data evidence ')).length !== 1) return false;
      const expected = step => (previousPlan !== 'full' && FULL_ONLY.has(step))
        || (previousPlan === 'focused' && step === 'Run pnpm test') || (cacheHit && CACHEABLE.has(step))
        ? 'skipped' : 'success';
      const must = name === 'test' ? [...required, originalEvidenceName(previousPlan,base,head,tree)]
        : cacheHit ? required.map(step => step === 'Record runtime-data evidence fresh' ? 'Record runtime-data evidence exact-main' : step)
        : required;
      return must.every(step => job.steps.filter(s => s.name === step && s.status === 'completed'
          && s.conclusion === expected(step)).length === 1)
        && job.steps.every(step => step.status === 'completed' && step.conclusion === expected(step.name));
    }));
}

export function hasFullParallelProof(run, jobs, base) {
  if (!SHA.test(base ?? '') || !run || run.head_sha !== base || run.head_branch !== 'main'
      || run.event !== 'push' || run.path !== '.github/workflows/ci.yml'
      || run.status !== 'completed' || run.conclusion !== 'success'
      || !Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt)
      || run.run_attempt < 1 || !Array.isArray(jobs)) return false;
  return Object.entries(FULL_LANES).every(([name, required]) => {
    const matching = jobs.filter(job => job.name === name);
    if (matching.length !== 1) return false;
    const job = matching[0];
    return job.head_sha === base && job.run_id === run.id
      && job.status === 'completed' && job.conclusion === 'success'
      && Array.isArray(job.steps) && job.steps.length > 0
      && job.steps.every(step => step.status === 'completed' && step.conclusion === 'success')
      && required.every(step => job.steps.filter(s => s.name === step).length === 1);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { CI_PLAN: plan, CI_PLAN_RESULT: planResult, CI_PACKAGE_RESULT: packageResult,
    CI_RUNTIME_RESULT: runtimeResult, CI_EVIDENCE_SOURCE: source, CI_EVIDENCE_RUN: proofRun } = process.env;
  if (!verifyRequiredLanes({ plan, planResult, packageResult, runtimeResult, source, proofRun })) {
    console.error('Required verification lane missing, failed, cancelled or skipped.');
    process.exitCode = 1;
  } else console.log('All required verification lanes passed: ' + plan);
}
