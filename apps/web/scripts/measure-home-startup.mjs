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
  const ready = cpu();
  const size = await home();
  const cold = cpu();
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
  const result = { roster,sources,parsing,ready, first:delta(cold,ready), cold, warm:median(warmed), size, bytes, files:loaded.length, flag, conflict };
  process.stdout.write('PROBE '+JSON.stringify(result)+'\n', () => process.exit(0));
}
async function measure() {
  await assertNoImplicitNextEnvironmentFiles(root);
  const env = createDefaultOffSmokeEnvironment(process.env, 3000);
  const scratch = [];
  function build(label) {
    const dir = mkdtempSync(resolve('..','ibmeasure-'));
    scratch.push(dir);
    cpSync(root,dir,{recursive:true,filter:p=>!['node_modules','.git','.next','.turbo','tsconfig.tsbuildinfo'].includes(p.split(sep).pop())});
    symlinkSync(join(root,'node_modules'),join(dir,'node_modules'),'dir');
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
    console.log('HOME scratch build OK',label);
    return dir;
  }
  try {
    const dirs={base:build('base'),split:build('split')};
    for(let n=0;n<=12;n++) {
      const pair={};
      for(const k of n%2 ? ['base','split'] : ['split','base']) {
        const run=spawnSync(process.execPath,[entry,'--child',n===0?'observe':'timed'],{cwd:dirs[k],env,encoding:'utf8',timeout:35000});
        const data=run.stdout?.match(/^PROBE (.+)$/m);
        if(!data || run.status!==0) {
          console.log('HOME probe failed',k,run.status,run.signal,run.stderr?.slice(-600));
          throw Error('Isolated request failed');
        }
        pair[k]=JSON.parse(data[1]);
      }
      console.log('HOME pair '+JSON.stringify({n,...pair}));
    }
  } finally {
    for(const dir of scratch) rmSync(dir,{recursive:true,force:true});
  }
}
if(process.argv[2]==='--child' && root.split(sep).pop().startsWith('ibmeasure-')) await probe();
else if(process.env.GITHUB_ACTIONS==='true' && process.env.GITHUB_HEAD_REF==='wip-home-startup-2ccca04') await measure();
