import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

// Best-effort diagnostics only. Timing never overrides a verification result.
// Print only known lane names, durations, and statuses; no API payload or secrets.
const names = new Set(['verification-plan','package-checks','runtime-checks','documentation-impact']);
const statuses = new Set(['success','failure','cancelled','skipped']);
try {
  const { GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt,
    GITHUB_STEP_SUMMARY: summary, CI_PLAN: plan } = process.env;
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository ?? '') ||
      !/^\d+$/.test(run ?? '') || !/^\d+$/.test(attempt ?? '') || !summary) throw new Error();
  const response = JSON.parse(execFileSync('gh',['api',
    'repos/'+repository+'/actions/runs/'+run+'/attempts/'+attempt+'/jobs?per_page=100'],
    {encoding:'utf8',timeout:10000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']}));
  const lines = ['## CI timing', 'Verification plan: '+(['full','focused','focused-ui'].includes(plan)?plan:'unknown'),
    '', '| Lane | Result | Wall seconds |', '| --- | --- | ---: |'];
  let total=0;
  for (const job of response.jobs ?? []) {
    if (!names.has(job.name)) continue;
    const duration = Math.round((Date.parse(job.completed_at)-Date.parse(job.started_at))/1000);
    const valid = Number.isFinite(duration)&&duration>=0;
    if(valid) total+=duration;
    lines.push('| '+job.name+' | '+(statuses.has(job.conclusion)?job.conclusion:'unavailable')+' | '+(valid?duration:'—')+' |');
  }
  lines.push('', 'Sum of measured runner seconds (not wall-clock latency): '+total, '');
  appendFileSync(summary,lines.join('\n'));
} catch {
  console.log('Timing unavailable; verification result unchanged.');
}
