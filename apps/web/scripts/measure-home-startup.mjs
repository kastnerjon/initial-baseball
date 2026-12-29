// Disposable CI measurement only. No production credentials or network traffic.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertNoImplicitNextEnvironmentFiles, createDefaultOffSmokeEnvironment } from './qa-default-off-browser-safety.mjs';

const require = createRequire(import.meta.url);
const read = p => readFileSync(p, 'utf8');
const entry = fileURLToPath(import.meta.url);
const root = process.cwd();
const cpu = () => { const c = process.cpuUsage(); return Math.round((c.user + c.system) / 100) / 10; };
const delta = (a,b) => Math.round((a-b)*10)/10;
const median = xs => xs.slice().sort((a,b) => a-b)[Math.floor(xs.length/2)];

async function probe() {
  await assertNoImplicitNextEnvironmentFiles(root);
  const fixture = read('local-home.json');
  const day = JSON.parse(fixture).prepared_from;
  const http = await import('node:http');
  let calls=0;
  const db = http.createServer(async (req,res)=>{
    if(req.method!=='POST'||req.url?.split('?')[0]!=='/rest/v1/rpc/read_authoritative_original_primary'){
      res.writeHead(404).end();return;
    }
    let body='';
    for await(const chunk of req) body+=chunk;
    if(JSON.parse(body).p_date!==day){res.writeHead(400).end();return;}
    calls++;
    res.writeHead(200,{'Content-Type':'application/json'}).end(fixture);
  });
  await new Promise((ok,fail)=>db.once('error',fail).listen(0,'127.0.0.1',ok));
  Object.assign(process.env,{
    SUPABASE_URL:'http://127.0.0.1:'+db.address().port,
    SUPABASE_SERVICE_ROLE_KEY:'loopback-only',
    ORIGINAL_PRIMARY_RELEASE_MODE:'prepared', ORIGINAL_PRIMARY_REQUIRED_FROM:day,
    ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED:'true',
    CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED:'true',
  });
  const parsing = [];
  const original = JSON.parse;
  if (process.argv[3] === 'observe') JSON.parse = function(input, ...args) {
    if (typeof input !== 'string' || input.length < 100000) return original(input, ...args);
    const before = cpu();
    const parsed = original(input, ...args);
    parsing.push([input.length,delta(cpu(),before),input.includes('dailyEligibilityTier')]);
    return parsed;
  };
  const { createServer, get } = await import('node:http');
  const app = require('next')({ dev: false, dir: root, hostname: '127.0.0.1' });
  await app.prepare();
  const server = createServer(app.getRequestHandler());
  await new Promise((ok,fail) => server.once('error',fail).listen(0,'127.0.0.1',ok));
  async function home() {
    return new Promise((ok,fail) => {
      get({hostname:'127.0.0.1',port:server.address().port,path:'/'}, res => {
        let bytes=0;
        res.on('data', part => { bytes+=part.length; });
        res.on('error', fail);
        res.on('end', () => res.statusCode===200 && bytes>1000 && !res.headers['x-nextjs-cache']
          ? ok(bytes) : fail(new Error('Unexpected homepage status or cache hit: '+res.statusCode)));
      }).on('error',fail);
    });
  }
  const profile = {};
  const ins = process.argv[3] === 'observe' ? new (await import('node:inspector/promises')).Session() : null;
  if (ins) {
    ins.connect();
    await ins.post('Profiler.enable');
    await ins.post('Profiler.start');
  }
  const ready = cpu();
  const size = await home();
  const cold = cpu();
  assert.equal(calls,1);
  if (ins) {
    const {profile:trace}=await ins.post('Profiler.stop');
    ins.disconnect();
    for(const node of trace.nodes){
      const u=node.callFrame.url, name=node.callFrame.functionName;
      const group = u.includes('/.next/server/')?'app':u.includes('/node_modules/next/')||u.includes('/next/dist/')?'next'
        :u.includes('/node_modules/')?'dependency':u.startsWith('node:')?'node'
        :name==='(garbage collector)'?'gc':name==='(idle)'?'idle':'other';
      profile[group]=(profile[group]||0)+(node.hitCount||0);
    }
  }
  JSON.parse = original;
  const loaded = Object.keys(require.cache).filter(f=>f.startsWith(resolve('.next/server')+sep) && f.endsWith('.js'));
  const warmed = [];
  for(let n=0;n<5;n++) {
    const start=cpu();
    await home();
    warmed.push(delta(cpu(),start));
  }
  const chunks = loaded.map(read);
  const bytes = chunks.reduce((sum,chunk)=>sum+Buffer.byteLength(chunk),0);
  const flag = chunks.some(s=>s.includes('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED'));
  const conflict = chunks.some(s=>s.includes('account_attempt_conflict'));
  const roster = chunks.reduce((n,s)=>n+s.split('dailyEligibilityTier').length-1,0);
  const sources = Object.keys(require.cache).filter(f=>f.endsWith('serving-players.json')).length;
  assert.equal(calls,6);
  const result = { profile,calls,roster,sources,parsing,ready, first:delta(cold,ready), cold, warm:median(warmed), size, bytes, files:loaded.length, flag, conflict };
  process.stdout.write('PROBE '+JSON.stringify(result)+'\n', () => process.exit(0));
}
async function measure() {
  await assertNoImplicitNextEnvironmentFiles(root);
  const env = createDefaultOffSmokeEnvironment(process.env, 3000);
  const scratch = [];
  function copy() {
    const dir = mkdtempSync(resolve('..','ibmeasure-'));
    scratch.push(dir);
    cpSync(root,dir,{recursive:true,filter:p=>!['node_modules','.git','.next','.turbo','tsconfig.tsbuildinfo'].includes(p.split(sep).pop())});
    symlinkSync(join(root,'node_modules'),join(dir,'node_modules'),'dir');
    return dir;
  }
  function createFixture() {
    const dir=copy();
    const path=join(dir,'app/canonicalDailyPlayerLookup.qa.ts');
    writeFileSync(path,read(path)+"\nimport { getDailyPuzzleNumber } from '@initial-baseball/daily';\nimport { getPacificDailyDateString } from './getPacificDailyDateString';\nimport { prepareOriginalPrimaryFields } from './serverPreparedPrimary';\nimport { decodeDailyPuzzleRow } from './supabaseDailyPuzzleRowCodec';\nimport { writeFileSync } from 'node:fs';\n\nit('makes isolated prepared homepage data', async () => {\n  const now = new Date();\n  const date = getPacificDailyDateString(now);\n  const before = new Date(now.getTime()-2*86400000).toISOString();\n  const resolve = createDailyPlayerIdResolver();\n  const lookup = createCanonicalDailyPlayerLookup(dailyEligiblePlayers, baseballPlayers, resolve);\n  const ids = [...lookup.keys()].filter(id=>lookup.get(id)?.dailyEligible && lookup.get(id)?.careerStats).slice(0,9);\n  expect(ids).toHaveLength(9);\n  const row = {\n    id:'daily-'+date+'-v1',puzzle_date:date,puzzle_number:getDailyPuzzleNumber(date),\n    version:1,revision:1,status:'scheduled',lineup_contract_version:1,\n    selections:ids.map((canonicalPlayerId,i)=>({slot:i+1,canonicalPlayerId,source:'manual'})),\n    created_at:before,created_by:'editor',updated_at:before,updated_by:'editor',\n    scheduled_at:before,scheduled_by:'editor',published_at:null,published_by:null,\n    archived_at:null,archived_by:null,sealed_snapshot_date:null,\n  };\n  const fields=await prepareOriginalPrimaryFields(decodeDailyPuzzleRow(row),{\n    ORIGINAL_PRIMARY_RELEASE_MODE:'prepared',ORIGINAL_PRIMARY_REQUIRED_FROM:date,\n    ORIGINAL_PRIMARY_AUTHORITATIVE_READ_ENABLED:'true',\n  },()=>getPacificDailyDateString(new Date(before)));\n  expect(fields.prepared_snapshot?.schemaVersion).toBe(1);\n  writeFileSync('local-home.json', JSON.stringify({\n    editorial:{...row,prepared_snapshot:{...fields.prepared_snapshot,preparedAt:before}},\n    observed_at:now.toISOString(),receipt:null,required_from:date,prepared_from:date,\n  }),{flag:'wx',mode:0o600});\n});\n");
    const run=spawnSync(process.execPath,[join(root,'node_modules/vitest/vitest.mjs'),'run','--config','scripts/vitest.custom-issuability.config.ts','app/canonicalDailyPlayerLookup.qa.ts','-t','makes isolated prepared homepage data'],{cwd:dir,env:{...env,NODE_ENV:'test'},encoding:'utf8',timeout:70000});
    if(run.status!==0) {
      const code=run.stderr?.match(/(?:Error|TypeError): [^\n]{1,95}/)?.[0];
      throw Error('Fixture prep failed: '+(code||run.status));
    }
    return read(join(dir,'local-home.json'));
  }
  function build(label,fixture) {
    const dir=copy();
    function edit(file,search,replace) {
      const path=join(dir,'app',file), body=read(path);
      assert.equal(body.split(search).length,2);
      writeFileSync(path,body.replace(search,replace));
    }
    // The local default-off homepage uses ISR. Exercise an actual render in BOTH copies.
    edit('page.tsx','const revalidate = 60;', "const dynamic = 'force-dynamic';");
    if(label==='split') {
      const source=read(join(dir,'app/serverCustomLineupV2GameplayHttp.ts'));
      const predicate=source.match(/export function isCustomLineupV2GameplayTransportEnabled\([\s\S]*?\n\}/)?.[0];
      assert(predicate?.includes('CUSTOM_LINEUP_V2_GAMEPLAY_TRANSPORT_ENABLED'));
      const flag=join(dir,'app/serverCustomLineupV2GameplayFlag.ts');
      assert(!existsSync(flag));
      writeFileSync(flag,"import 'server-only';\n"+predicate+'\n');
      for(const file of ['layout.tsx','components/DailyModePage.tsx']) edit(file,'serverCustomLineupV2GameplayHttp','serverCustomLineupV2GameplayFlag');
    }
    const run=spawnSync(process.execPath,[require.resolve('next/dist/bin/next'),'build'],{cwd:dir,env,encoding:'utf8',timeout:300000});
    if(run.status!==0) {
      console.log('HOME build failed',label,run.status,run.signal,run.stderr?.slice(-1100));
      throw Error('Isolated build failed');
    }
    writeFileSync(join(dir,'local-home.json'),fixture,{flag:'wx',mode:0o600});
    console.log('HOME scratch build OK',label);
    return dir;
  }
  try {
    const fixture=createFixture();
    const dirs={base:build('base',fixture),split:build('split',fixture)};
    for(let n=0;n<=12;n++) {
      const pair={};
      for(const k of n%2 ? ['base','split'] : ['split','base']) {
        const run=spawnSync(process.execPath,[entry,'--child',n===0?'observe':'timed'],{cwd:dirs[k],env,encoding:'utf8',timeout:35000});
        const data=run.stdout?.match(/^PROBE (.+)$/m);
        if(!data || run.status!==0) {
          console.log('HOME probe failed',k,run.status,run.signal,run.stderr?.includes('Unexpected homepage status') ? 'unexpected status' : 'probe failed');
          throw Error('Isolated request failed');
        }
        pair[k]=JSON.parse(data[1]);
      }
      console.log('PREPARED pair '+JSON.stringify({n,...pair}));
    }
  } finally {
    for(const dir of scratch) rmSync(dir,{recursive:true,force:true});
  }
}
if(process.argv[2]==='--child' && root.split(sep).pop().startsWith('ibmeasure-')) await probe();
else if(process.env.GITHUB_ACTIONS==='true' && process.env.GITHUB_HEAD_REF==='wip-home-startup-2ccca04') await measure();
