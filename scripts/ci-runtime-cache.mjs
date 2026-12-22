import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hasFullMainProof, main as trustedPlan } from './ci-verification-plan.mjs';

const SHA = /^[0-9a-f]{40}$/;
const MAX_ARCHIVE = 64 * 1024 * 1024;
const DIRS = [
  'canonical-universe','canonical-season-facts','canonical-season-aggregates','canonical-season-cards',
  'canonical-career-aggregates','canonical-career-cards','canonical-season-enrichment',
  'canonical-career-enrichment','canonical-runtime-payload',
];

export function isTrustedRuntimeArtifact(artifact, run, base) {
  const source = artifact?.workflow_run;
  return Number.isSafeInteger(artifact?.id) && artifact.id > 0
    && artifact.name === 'canonical-baseball-data' && artifact.expired === false
    && Number.isSafeInteger(artifact.size_in_bytes) && artifact.size_in_bytes > 0 && artifact.size_in_bytes <= MAX_ARCHIVE
    && /^sha256:[0-9a-f]{64}$/.test(artifact.digest ?? '')
    && SHA.test(base ?? '') && run?.head_sha === base && source?.id === run.id
    && source.head_branch === 'main' && source.head_sha === base
    && Number.isSafeInteger(source.repository_id) && source.repository_id === source.head_repository_id
    && source.repository_id === run.repository?.id && source.repository_id === run.head_repository?.id;
}

function git(...args) {
  return execFileSync('git',args,{encoding:'utf8',timeout:10000,maxBuffer:4*1024*1024});
}
function api(path) {
  return JSON.parse(execFileSync('gh',['api',path],{encoding:'utf8',timeout:12000,
    maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']}));
}

// Only a focused plan proven by trusted current-base code may reuse data.
// Full/main runs always regenerate. A cache miss or corrupt archive is not a
// CI failure; regenerate locally. Never restore PR-origin artifacts.
export function restoreRuntimeData(env = process.env) {
  const {CI_PLAN:plan,CI_BASE_SHA:base,GITHUB_REPOSITORY:repository} = env;
  if (!['focused','focused-ui'].includes(plan) || env.GITHUB_EVENT_NAME !== 'pull_request'
      || !SHA.test(base ?? '') || !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository ?? '')) return 'fresh';
  let staging;
  const moved = [];
  try {
    if (trustedPlan(env) !== plan) return 'fresh';
    const targets = DIRS.map(dir=>'packages/baseball-data/reports/'+dir);
    if (git('ls-files','--',...targets).trim() || targets.some(path=>existsSync(path))) return 'fresh';
    const reports = resolve('packages/baseball-data/reports');
    if (existsSync(reports) && !lstatSync(reports).isDirectory()) return 'fresh';
    const root = 'repos/'+repository+'/actions/';
    const list = api(root+'workflows/ci.yml/runs?event=push&branch=main&status=success&head_sha='+base+'&per_page=10');
    for (const run of Array.isArray(list.workflow_runs) ? list.workflow_runs : []) {
      if (!Number.isSafeInteger(run.id) || !Number.isSafeInteger(run.run_attempt)
          || run.run_attempt < 1 || run.head_sha !== base) continue;
      const result = api(root+'runs/'+run.id+'/attempts/'+run.run_attempt+'/jobs?per_page=100');
      if (!hasFullMainProof(run,result.jobs,base)) continue;
      const artifacts = api(root+'runs/'+run.id+'/artifacts?name=canonical-baseball-data&per_page=100').artifacts;
      const matching = (Array.isArray(artifacts)?artifacts:[]).filter(a=>a.name==='canonical-baseball-data');
      if (matching.length !== 1 || !isTrustedRuntimeArtifact(matching[0],run,base)) continue;
      const artifact = matching[0];
      const bytes = execFileSync('gh',['api',root+'artifacts/'+artifact.id+'/zip'],
        {timeout:45000,maxBuffer:MAX_ARCHIVE,stdio:['ignore','pipe','pipe']});
      if ('sha256:'+createHash('sha256').update(bytes).digest('hex') !== artifact.digest) return 'fresh';
      staging = mkdtempSync(join(tmpdir(),'ib-canonical-data-'));
      const zip = join(staging,'data.zip'), unpacked = join(staging,'unpacked');
      writeFileSync(zip,bytes,{mode:0o600});
      execFileSync('python3',[fileURLToPath(new URL('./ci-runtime-cache.py',import.meta.url)),zip,unpacked],
        {timeout:45000,stdio:'ignore'});
      mkdirSync(reports,{recursive:true});
      for (const dir of DIRS) {
        const target = join(reports,dir);
        if (existsSync(target)) throw new Error('Unexpected target');
        renameSync(join(unpacked,dir),target);
        moved.push(target);
      }
      console.error('Reused canonical data from exact full main run '+run.id+' (verified artifact digest).');
      return 'exact-main';
    }
  } catch {
    // Roll back only newly staged directories. A cleanup error is fatal
    // rather than silently proceeding with partly restored artifacts.
    for (const path of moved) rmSync(path,{recursive:true,force:true});
    console.error('Canonical data reuse unavailable; generating fresh data.');
  } finally {
    if (staging) rmSync(staging,{recursive:true,force:true});
  }
  return 'fresh';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(restoreRuntimeData()+'\n');
