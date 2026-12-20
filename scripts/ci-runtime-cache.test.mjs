import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTrustedRuntimeArtifact, restoreRuntimeData } from './ci-runtime-cache.mjs';

const base='a'.repeat(40);
const run={id:42,head_sha:base,repository:{id:17},head_repository:{id:17}};
const artifact={id:123,name:'canonical-baseball-data',expired:false,size_in_bytes:100,
  digest:'sha256:'+'b'.repeat(64),
  workflow_run:{id:42,head_branch:'main',head_sha:base,repository_id:17,head_repository_id:17}};

test('runtime artifact must belong to the exact trusted full-main run and have a verified digest',()=>{
  assert.equal(isTrustedRuntimeArtifact(artifact,run,base),true);
  for(const delta of [{id:0},{name:'other'},{expired:true},{size_in_bytes:0},{size_in_bytes:1e9},{digest:''},
    {workflow_run:{...artifact.workflow_run,id:43}},{workflow_run:{...artifact.workflow_run,head_branch:'feature'}},
    {workflow_run:{...artifact.workflow_run,head_sha:'c'.repeat(40)}},
    {workflow_run:{...artifact.workflow_run,head_repository_id:18}}])
    assert.equal(isTrustedRuntimeArtifact({...artifact,...delta},run,base),false);
  assert.equal(isTrustedRuntimeArtifact(artifact,{...run,head_repository:{id:18}},base),false);
  assert.equal(isTrustedRuntimeArtifact(artifact,run,'c'.repeat(40)),false);
  assert.equal(restoreRuntimeData({CI_PLAN:'full',GITHUB_EVENT_NAME:'push'}),'fresh');
  assert.equal(restoreRuntimeData({CI_PLAN:'focused',GITHUB_EVENT_NAME:'push'}),'fresh');
});
