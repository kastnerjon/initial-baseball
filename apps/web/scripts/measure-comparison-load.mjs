// Disposable CI measurement only. No production credentials or network traffic.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { cpSync, statSync, readdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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

import { flushCompileCache, getCompileCacheDir } from 'node:module';
async function probe() {
  await assertNoImplicitNextEnvironmentFiles(root);
  const fixture = read('local-home.json');
  const day = JSON.parse(fixture).prepared_from;
  const http = await import('node:http');
  const route=process.argv[4], traced=process.argv[3]==='trace';
  const id=JSON.parse(fixture).editorial.prepared_snapshot.puzzleId;
  assert(id);
  const path=route==='home'?'/':route==='compare'?'/api/daily/comparison/at-bat?'+new URLSearchParams({
    puzzleId:id,date:day,pitch:'all',ruleset:'points-v4',
  }):'/api/players/search?q=ma';
  const stamp=createRequire(join(root,'local.cjs'));
  function mark(name){if(traced) stamp('./stage-'+name+'.cjs');}
  let calls=0,buckets=0;
  const events=[];
  const stampCPU=()=>{if(events.length<4) events.push(cpu());};
  const db = http.createServer(async (req,res)=>{
    if(req.method==='POST' && req.url?.split('?')[0]==='/rest/v1/rpc/daily_nine_scorecard_buckets_v1') {
      let text='';
      for await(const chunk of req) text+=chunk;
      const body=JSON.parse(text);
      if(body.p_puzzle_id!==id||body.p_puzzle_date!==day) {res.writeHead(400).end();return;}
      buckets++;stampCPU();
      res.writeHead(200,{'Content-Type':'application/json'}).end('[]');
      return;
    }
    if(req.method!=='POST'||req.url?.split('?')[0]!=='/rest/v1/rpc/read_authoritative_original_primary'){
      res.writeHead(404).end();return;
    }
    let body='';
    for await(const chunk of req) body+=chunk;
    if(JSON.parse(body).p_date!==day){res.writeHead(400).end();return;}
    calls++;stampCPU();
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
  let lastResult;
  const parsing = [];
  let observedRoster;
  const original=JSON.parse;
  if(traced) JSON.parse = function(input,...args) {
    if(typeof input!=='string' || input.length<100000) return original(input,...args);
    const before=cpu(), parsed=original(input,...args);
    parsing.push([input.length,delta(cpu(),before)]);
    if(Array.isArray(parsed)&&parsed.length>10000&&parsed[0]?.dailyEligibilityTier!==undefined) observedRoster=parsed;
    return parsed;
  };
  const metrics={};
  globalThis.__ibTime = function(label,fn) {
    const start=cpu(), value=fn();
    metrics[label]=(metrics[label]??0)+delta(cpu(),start);
    return value;
  };
  mark('start');
  const { createServer, get } = await import('node:http');
  const app = require('next')({ dev: false, dir: root, hostname: '127.0.0.1' });
  await app.prepare();
  const server = createServer(app.getRequestHandler());
  await new Promise((ok,fail) => server.once('error',fail).listen(0,'127.0.0.1',ok));
  async function request() {
    const body=await new Promise((ok,fail)=>{
      http.get({hostname:'127.0.0.1',port:server.address().port,path},res=>{
        const chunks=[];
        res.on('data',c=>chunks.push(c));
        res.on('error',fail);
        res.on('end',()=>res.statusCode===200 && !res.headers['x-nextjs-cache']
          ? ok(Buffer.concat(chunks)) : fail(Error('status '+res.statusCode)));
      }).on('error',fail);
    });
    if(route==='compare') {
      const rows=JSON.parse(body.toString());
      assert(rows.length===9 && rows.every(x=>x.kind==='at-bat'));
      lastResult=rows.map(({freshness,...row})=>row);
    } else if(route==='search') assert(JSON.parse(body.toString()).results.length>0);
    else assert(body.length>1000);
  }
  mark('ready');
  const ready=cpu();
  await request();
  const cold=cpu();
  mark('cold');
  JSON.parse=original;
  const firstMetrics={...metrics};
  const dbTimes=events.map(t=>delta(t,ready));
  const warmed=[];
  for(let n=0;n<5;n++) {
    const start=cpu();
    await request();
    warmed.push(delta(cpu(),start));
  }
  assert.equal(calls,route==='search'?0:6);
  assert.equal(buckets,route==='compare'?6:0);
  const files=Object.keys(require.cache).filter(p=>p.startsWith(resolve('.next/server')+sep)&&p.endsWith('.js'));
  const bytes=files.reduce((n,p)=>n+Buffer.byteLength(read(p)),0);
  const cache=Boolean(getCompileCacheDir());
  if(cache) flushCompileCache();
  if(traced){
    const source=JSON.parse(read('../../packages/baseball-data/src/generated/serving-players.json'));
    assert(observedRoster&&(await import('node:util')).isDeepStrictEqual(observedRoster,source),'serving roster changed');
  }
  const thirdParty=Object.keys(require.cache).filter(p=>p.includes('/node_modules/') && p.endsWith('.js'));
  const packages=thirdParty.reduce((n,p)=>n+(statSync(p,{throwIfNoEntry:false})?.size??0),0);
  const sdk=thirdParty.filter(p=>p.includes('supabase')).length;
  const answer=JSON.stringify(lastResult);
  if(modeForCheck()){
    const wrong=new URL(path,'http://localhost');
    wrong.searchParams.set('puzzleId','mismatched-qa-puzzle');
    const status=await new Promise((ok,fail)=>http.get({hostname:'127.0.0.1',port:server.address().port,path:wrong.pathname+wrong.search},res=>{res.resume();res.on('end',()=>ok(res.statusCode));}).on('error',fail));
    assert.equal(status,404);
    assert.equal(buckets,6);
  }
  function modeForCheck(){return route==='compare'&&traced;}
  const result={node:process.version,answer,dbTimes,sdk,packages,ready,first:delta(cold,ready),cold,warm:median(warmed),cache,bytes,files:files.length,calls,buckets,parsing,metrics:firstMetrics};
  process.stdout.write('PROBE '+JSON.stringify(result)+'\n',()=>process.exit(0));
}

// Trace only the main thread and union overlapping/nested CPU intervals.
function summarize(file) {
  const events = JSON.parse(read(file)).traceEvents.filter(e=>e.tid===e.pid && e.tts>=0);
  const mark = name => events.find(e=>e.ph==='b' && e.name.includes('stage-'+name+'.cjs'))?.tts;
  // All nested CommonJS loads can carry the same event ID. Match synchronous
  // begin/end pairs by nesting and verify labels instead of keying on ID.
  const stack=[], loads=[], compiles=[], parses=[];
  let mismatches=0;
  for (const e of events) {
    if (e.cat.includes('module_timer')) {
      if(e.ph==='b') stack.push(e);
      if(e.ph==='e') {
        const start=stack.pop();
        if(!start || start.name!==e.name || start.tts>e.tts) mismatches++;
        else if(!stack.length) loads.push([start.tts,e.tts]);
      }
    }
    if(e.ph==='X' && e.cat.includes('v8.compile') && e.tdur>0) {
      compiles.push([e.tts,e.tts+e.tdur]);
      if(e.name.startsWith('V8.Parse')) parses.push([e.tts,e.tts+e.tdur]);
    }
  }
  const stage = (lo,hi)=>{
    if(!lo || !hi || hi<=lo) return null;
    function duration(xs){
      let end=lo,total=0;
      for(const [a,b] of xs.slice().sort((x,y)=>x[0]-y[0])){
        if(a>=hi) break;
        total+=Math.max(0,Math.min(hi,b)-Math.max(a,end));
        end=Math.max(end,b);
      }
      return total;
    }
    const compile=duration(compiles),load=duration(loads),both=compile+load-duration([...loads,...compiles]);
    const ms=us=>Math.round(us/100)/10;
    return {main:ms(hi-lo),compiling:ms(compile),duringRequire:ms(load),overlap:ms(both),parseJS:ms(duration(parses)),rest:ms(hi-lo-load-compile+both)};
  };
  return {unmatched:mismatches+stack.length,setup:stage(mark('start'),mark('ready')),first:stage(mark('ready'),mark('cold'))};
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
  function build(fixture,variant) {
    const dir=copy();
    function edit(file,search,replace) {
      const path=join(dir,'app',file), body=read(path);
      assert.equal(body.split(search).length,2);
      writeFileSync(path,body.replace(search,replace));
    }
    // The local default-off homepage uses ISR. Exercise a real request-time render in the local copy.
    edit('page.tsx','const revalidate = 60;', "const dynamic = 'force-dynamic';");
    if(variant==='file'){
      const conf=join(dir,'next.config.mjs');
      writeFileSync(conf,read(conf)+'\n'+"import { fileURLToPath } from 'node:url';\nnextConfig.webpack = (config, {isServer,nextRuntime}) => {\n  if(isServer && nextRuntime === 'nodejs'){\n    config.resolve.alias['./generated/serving-players.json$']=fileURLToPath(new URL('./roster-local.mjs',import.meta.url));\n  }\n  return config;\n};\n");
      writeFileSync(join(dir,'roster-local.mjs'),"import 'server-only';\nimport {readFileSync} from 'node:fs';\nimport {resolve} from 'node:path';\nconst list=JSON.parse(readFileSync(resolve(process.cwd(),'../../packages/baseball-data/src/generated/serving-players.json'),'utf8'));\nexport default list;\n",{flag:'wx'});
    }
    if(variant==='rpc'){
      // Estimate SDK overhead while still issuing identical local read requests.
      edit('serverSupabaseClient.ts',"import { createClient, type SupabaseClient }","import type { SupabaseClient }");
      edit('serverSupabaseClient.ts','createClient(supabaseUrl, serviceRoleKey, options)',"{\n  // Diagnostic ceiling only. Never send anything outside this disposable loopback listener.\n  if (!/^http:\\/\\/127\\.0\\.0\\.1:\\d+$/.test(supabaseUrl) || serviceRoleKey!=='loopback-only') throw new Error('Loopback only.');\n  return {async rpc(name:string, args:unknown) {\n    if(name!=='read_authoritative_original_primary' && name!=='daily_nine_scorecard_buckets_v1') throw new Error('Read only.');\n    const response=await fetch(supabaseUrl+'/rest/v1/rpc/'+name,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});\n    if(!response.ok) throw new Error('Failed fixture read.');\n    return {data:await response.json(),error:null};\n  }} as unknown as SupabaseClient;\n}");
    }
    function wrap(file, label, target) {
      const time = "((globalThis as typeof globalThis & {__ibTime?: <T>(key:string,fn:()=>T)=>T}).__ibTime ?? (<T,>(_key:string,fn:()=>T)=>fn()))";
      edit(file,target,time+"('"+label+"',()=>"+target+")");
    }
    wrap('canonicalDailyPlayerLookup.ts','map',"createCanonicalDailyPlayerLookup(\n    dailyEligiblePlayers, baseballPlayers, createDailyPlayerIdResolver(),\n  )");
    wrap('serverPreparedPrimary.ts','restore','restoreOriginalPrimary(snapshot, expected)');
    wrap('api/players/search/route.ts','prepare','prepareCanonicalPlayerSearch(getCanonicalSearchCandidates())');
    if(variant!=='rpc') wrap('serverSupabaseClient.ts','sdkInit','createClient(supabaseUrl, serviceRoleKey, options)');
    wrap('serverCanonicalData.ts','index','getCanonicalRuntime().getPlayerIndex()');
    const run=spawnSync(process.execPath,[require.resolve('next/dist/bin/next'),'build'],{cwd:dir,env,encoding:'utf8',timeout:300000});
    if(run.status!==0) {
      console.log('Build failed',run.status,run.signal,run.stderr?.slice(-950));
      throw Error('Isolated build failed');
    }
    writeFileSync(join(dir,'local-home.json'),fixture,{flag:'wx',mode:0o600});
    for(const name of ['start','ready','cold']) writeFileSync(join(dir,'stage-'+name+'.cjs'),'',{flag:'wx'});
    return dir;
  }
  try {
    const fixture=createFixture();
    const variants=['base','file','rpc'];
    const dirs=Object.fromEntries(variants.map(kind=>[kind,build(fixture,kind)]));
    let expected;
    const binaries = [process.execPath];
    // Exercise the host's production major on the same built files if already on this runner.
    const tools = process.env.RUNNER_TOOL_CACHE;
    if (tools && resolve(tools) === '/opt/hostedtoolcache' && process.arch === 'x64' && !process.version.startsWith('v24.')) {
      const installed = join(tools, 'node');
      const versions = readdirSync(installed).filter(x => /^24\.\d+\.\d+$/.test(x))
        .sort((a,b) => b.localeCompare(a, 'en', { numeric:true }));
      for (const version of versions) {
        const exe = join(installed, version, 'x64/bin/node');
        if (!statSync(exe, {throwIfNoEntry:false})?.isFile()) continue;
        const check = spawnSync(exe,['--version'],{env,encoding:'utf8',timeout:5000});
        if (check.status===0 && check.stdout.trim()==='v'+version) {
          binaries.push(exe);
          break;
        }
      }
    }
    let binary=process.execPath;
    function run(dir,route,cache,mode) {
      const trace=join(dir,'v8-local.json');
      const flags=mode==='trace'?['--trace-event-categories=disabled-by-default-v8.compile,node.module_timer','--trace-event-file-pattern='+trace]:[];
      const overrides=cache?{NODE_COMPILE_CACHE:join(dir,'bytecode-'+route+'-'+binaries.indexOf(binary))}:{NODE_DISABLE_COMPILE_CACHE:'1'};
      const child=spawnSync(binary,[...flags,entry,'--child',mode,route],{cwd:dir,env:{...env,...overrides},encoding:'utf8',timeout:35000});
      const data=child.stdout?.match(/^PROBE (.+)$/m);
      if(!data || child.status!==0) {
        console.log('Probe failed',route,mode,child.status,child.signal,child.stderr?.match(/status [0-9]{3}|AssertionError|ERR_[A-Z_]+/)?.[0]);
        throw Error('Isolated request failed');
      }
      const value=JSON.parse(data[1]);
      assert.equal(value.cache,cache);
      expected??=value.answer;
      assert(expected && value.answer===expected,'slot projection changed');
      delete value.answer;
      if(mode==='trace') {
        try { value.trace=summarize(trace); }
        finally { rmSync(trace,{force:true}); }
      }
      return value;
    }
    for (const exe of binaries) {
      binary=exe;
      const samples=[];
      for(const kind of variants) run(dirs[kind],'compare',true,'prime');
      for(let n=0;n<16;n++){
        const cache=n%2===1;
        const mode=n<2 || n>=14?'trace':'time';
        const group={n,cache,mode};
        for(let i=0;i<3;i++){
          const k=variants[(i+Math.floor(n/2))%3];
          group[k]=run(dirs[k],'compare',cache,mode);
        }
        group.node=group.base.node;
        assert(variants.every(name=>group[name].node===group.node));
        samples.push(group);
        console.log('COMPOSITION '+JSON.stringify(group));
      }
      const summary = [];
      for (const cache of [true,false]) {
        const timed = samples.filter(r=>r.cache===cache && r.mode==='time');
        assert.equal(timed.length,6);
        for (const name of variants) {
          const middle=k=> {
            const v=timed.map(s=>s[name][k]).sort((a,b)=>a-b);
            return ((v[2]+v[3])/2).toFixed(2);
          };
          summary.push([timed[0].node,cache,name,middle('cold'),middle('first'),middle('warm')].join(' | '));
        }
      }
      console.log('::notice::Daily CPU medians in ms (runtime, cache, variant, cold, first request, warm) '+summary.join(' / '));
    }
  } finally {
    for(const dir of scratch) rmSync(dir,{recursive:true,force:true});
  }
}
if(process.argv[2]==='--child' && root.split(sep).pop().startsWith('ibmeasure-')) await probe();
else if(process.env.GITHUB_ACTIONS==='true' && process.env.GITHUB_HEAD_REF==='wip-comparison-load-2ccca04') await measure();
