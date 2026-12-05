// Called only from the disposable pg_virtualenv migration harness.
// Synthetic JWTs and database credentials never leave loopback.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

const secret = 'disposable-seal-http-proof-only-not-a-hosted-key';
const password = 'disposable-seal-authenticator';
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const jwt = role => {
  const content = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({ role });
  return content + '.' + createHmac('sha256',secret).update(content).digest('base64url');
};
const literal = value => "'" + JSON.stringify(value).replaceAll("'","''") + "'";
const fixtureIds = Array.from({length:9},(_,i)=>'http-fixture-'+(i+1));
const selections = fixtureIds.map((canonicalPlayerId,i)=>({slot:i+1,canonicalPlayerId,source:'manual'}));
const columns = 'id,puzzle_date,puzzle_number,version,revision,status,lineup_contract_version,selections,created_at,created_by,updated_at,updated_by,scheduled_at,scheduled_by,published_at,published_by,archived_at,archived_by';
const record = (date,revision,actor='qa-http') => {
  const now = new Date().toISOString();
  return {id:'daily-'+date+'-v1',puzzle_date:date,puzzle_number:(Date.parse(date)-Date.parse('2026-04-27'))/86400000+1,
    version:1,revision,status:'scheduled',lineup_contract_version:1,selections,created_at:now,created_by:actor,
    updated_at:now,updated_by:actor,scheduled_at:now,scheduled_by:actor,published_at:null,published_by:null,
    archived_at:null,archived_by:null};
};

export async function testPostgrest(q, binary, extra) {
  assert.equal(process.env.IB_DISPOSABLE_SEAL_PROOF,'1');
  assert.match(process.env.PGHOST,/^(localhost|127\.0\.0\.1|\/)/);
  q("create role seal_http_authenticator noinherit login password '"+password+"'; grant anon, authenticated, service_role to seal_http_authenticator;");
  const socket=createServer();
  socket.listen(0,'127.0.0.1');
  await once(socket,'listening');
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  const child=spawn(binary,[],{env:{
    PATH:process.env.PATH,
    PGRST_DB_URI:'postgresql://seal_http_authenticator:'+password+'@127.0.0.1:'+process.env.PGPORT+'/'+q('select current_database()'),
    PGRST_DB_SCHEMAS:'public',PGRST_DB_ANON_ROLE:'anon',PGRST_JWT_SECRET:secret,
    PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(port),PGRST_DB_POOL:'2',
  },stdio:['ignore','ignore','pipe']});
  let errors='';
  child.stderr.on('data',c=>{errors+=c;});
  const exited=once(child,'exit');
  const base='http://127.0.0.1:'+port;
  async function request(path,method='GET',body,role='service_role') {
    const result=await fetch(base+path,{method,headers:{authorization:'Bearer '+jwt(role),
      'content-type':'application/json',prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body),
      signal:AbortSignal.timeout(3000)});
    return {status:result.status,data:await result.json()};
  }
  async function ok(path,method,body) {
    const result=await request(path,method,body);
    assert.ok(result.status>=200&&result.status<300,JSON.stringify(result));
    return result.data;
  }
  try {
    let ready=false;
    for(let i=0;i<60;i++){
      if(child.exitCode!==null)throw Error('Disposable PostgREST failed: '+errors);
      try { if((await fetch(base+'/',{signal:AbortSignal.timeout(1000)})).ok){ready=true;break;} }catch{}
      await delay(100);
    }
    assert.ok(ready,'Disposable PostgREST not ready: '+errors);
    const d='2099-12-27', row=record(d,0);
    const table='/daily_editorial_puzzles?select='+columns;
    const filter=table+'&puzzle_date=eq.'+d+'&lineup_contract_version=eq.1';
    assert.equal((await ok(table,'POST',row))[0].revision,0);
    assert.deepEqual((await ok(filter))[0].selections,selections);
    const {revision,status,updated_at,updated_by,scheduled_at,scheduled_by,published_at,published_by,archived_at,archived_by}=row;
    const patch={revision:revision+1,status,selections,updated_at,updated_by,scheduled_at,scheduled_by,published_at,published_by,archived_at,archived_by};
    assert.equal((await ok(filter+'&revision=eq.0','PATCH',patch))[0].revision,1);
    assert.deepEqual(await ok(filter+'&revision=eq.0','PATCH',patch),[]);
    const args={p_date:d,p_number:row.puzzle_number,p_id:'daily-'+d+'-editorial-12345678',p_revision:1,
      p_clues:{schemaVersion:1,hintLayout:[1,2,3,4],pitches:fixtureIds.map((canonicalPlayerId,i)=>({pitchNumber:i+1,canonicalPlayerId}))},p_actor:'qa-http'};
    for(const role of ['anon','authenticated']){
      assert.ok([401,403].includes((await request(filter,'GET',undefined,role)).status));
      assert.ok([401,403,404].includes((await request('/rpc/seal_original_primary','POST',args,role)).status));
      assert.ok([401,403].includes((await request('/original_primary_snapshots','GET',undefined,role)).status));
    }
    assert.equal(await ok('/rpc/seal_original_primary','POST',args),'created');
    assert.equal(await ok('/rpc/seal_original_primary','POST',args),'existing');
    assert.equal((await ok(filter))[0].revision,2);
    assert.ok([400,403].includes((await request(filter,'PATCH',{sealed_snapshot_date:null})).status));
    const changed=selections.map((x,i)=>i===0?{...x,canonicalPlayerId:'changed'}:x);
    assert.equal((await request(filter+'&revision=eq.2','PATCH',{...patch,revision:3,selections:changed})).status,400);
    assert.equal((await ok(filter))[0].revision,2);
    // The legacy batch RPC uses a full rowtype insert; preserve its actual HTTP boundary.
    const bdate='2099-12-28', batchRow=record(bdate,1,'chatops:assistant');
    const batch=q('select private.prepare_primary_daily_batch('+literal([{puzzleDate:bdate,canonicalPlayerIds:fixtureIds,schedule:true}])+'::jsonb)');
    const ticket=()=>q('select gen_random_uuid()');
    function claim(){
      const t=ticket();
      q("update private.daily_batch_items set ticket_hash=sha256(uuid_send('"+t+"'::uuid)),expires=clock_timestamp()+interval '1 minute' where batch='"+batch+"'");
      return JSON.parse(q("select public.claim_daily_batch_item('"+t+"')"));
    }
    const first=claim();
    const review={recordId:batchRow.id,puzzleDate:bdate,puzzleNumber:batchRow.puzzle_number,selections};
    assert.equal(await ok('/rpc/finish_daily_batch_item','POST',{p_lease:first.lease,p_preview:review,p_puzzle:null,p_failed:false}),true);
    q("select private.approve_primary_daily_schedule('"+batch+"',private.daily_batch_report('"+batch+"')->>'reviewDigest')");
    const second=claim();
    assert.equal(await ok('/rpc/finish_primary_daily_schedule','POST',{p_lease:second.lease,p_record:batchRow}),true);
    assert.equal((await ok(table+'&puzzle_date=eq.'+bdate))[0].id,batchRow.id);
    assert.equal(q("select sealed_snapshot_date is null from public.daily_editorial_puzzles where puzzle_date='"+bdate+"'"),'t');
    if (extra) await extra({request,ok});
    console.log('Original primary seal PostgREST PASS: legacy explicit projection, insert/CAS, role denial, sealed RPC and legacy batch RPC.');
  } finally {
    child.kill();
    await exited;
  }
}
