// Actual independent PostgreSQL sessions. Disposable local database ONLY.
// Install pinned pg in an isolated temp directory, not the application.
// Load the exact prerequisite migrations and candidate schema first.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {Client}=require('pg');
assert.equal(process.env.IB_DISPOSABLE_RACE_DB,'yes');
assert.equal(process.env.PGHOST,'127.0.0.1');
assert.ok(process.env.PGPORT && process.env.PGUSER && process.env.PGDATABASE);
const prefix='primary-daily-signed-attempt-v1.';
const token=x=>prefix+x+'.signature';
const digest=x=>x.repeat(64);
const owner=randomUUID(), creator=randomUUID();
const clients=[];
async function connect(name){
  const c=new Client({application_name:name});
  await c.connect();clients.push(c);
  await c.query("set statement_timeout='15s'; set lock_timeout='12s'");
  return c;
}
const one=async(c,sql,args=[])=> (await c.query(sql,args)).rows[0]?.v;
let observer,a,b,d,ts;
const pid=()=> 'daily-'+d+'-editorial-'+randomUUID().replaceAll('-','').slice(0,8);
const cid=()=> 'custom-lineup-v2-'+randomUUID();
const advance=(c,p,id,rev,old,next,facts=null,dg=null)=>one(c,
  'select public.advance_primary_daily_account_checkpoint($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) v',
  [owner,p,d,'ranked',id,ts,rev,old,next,facts===null?null:JSON.stringify(facts),dg]);
const select=(c,p,dg)=>one(c,'select public.select_custom_lineup_account_attempt($1,$2,$3,$4) v',[owner,p,'initial',dg]);
async function blocked(){
  for(let i=0;i<100;i++){
    if(await one(observer,"select exists(select 1 from pg_stat_activity where application_name='ib_active_race_b' and wait_event_type='Lock' and $1=any(pg_blocking_pids(pid))) v",[a.processID]))return;
    await delay(30);
  }
  throw Error('No actual lock wait on session A observed');
}
async function race(label,first,second,checkA,checkB){
  await a.query('BEGIN');await b.query('BEGIN');
  let pending;
  try {
    const x=await first(a);checkA(x);
    pending=second(b).then(value=>({value}),error=>({error}));
    await blocked();
    await a.query('COMMIT');
    const result=await pending;checkB(result);
    await b.query(result.error?'ROLLBACK':'COMMIT');
    console.log('PASS real lock overlap: '+label);
  } catch(e){
    await a.query('ROLLBACK').catch(()=>{});
    if(pending)await pending;
    await b.query('ROLLBACK').catch(()=>{});
    throw e;
  }
}
const status=s=>x=>assert.equal(x.status,s);
const success=s=>r=>{if(r.error)throw r.error;status(s)(r.value)};
const rejection=code=>r=>assert.equal(r.error?.code,code);
function envelope(p,id){
  const submission='primary-signed-'+id;
  const facts=Array.from({length:9},(_,i)=>({pitchNumber:i+1,initials:'HP',outcome:'K',hintsRevealed:0,wrongGuesses:0,resolution:'give_up'}));
  const result={submission_id:submission,schema_version:1,puzzle_id:p,puzzle_date:d,puzzle_number:1,ruleset_version:'points-v4',
    completed_at_bats:facts,summary:{points:0,maximumPoints:36,atBatsCompleted:9,totalAtBats:9,completed:true,strikeouts:9}};
  const rows=facts.map(f=>({attempt_id:submission,schema_version:1,puzzle_id:p,puzzle_date:d,puzzle_number:1,ruleset_version:'points-v4',
    pitch_number:f.pitchNumber,initials:f.initials,outcome:f.outcome,hints_revealed:0,wrong_guesses:0,resolution:'give_up',awarded_points:0}));
  return {facts,result,rows};
}
const complete=(c,p,id,dg=digest('a'))=>{
  const {result,rows}=envelope(p,id);
  return one(c,'select public.commit_primary_daily_signed_completion($1,$2,$3,$4,$5,$6,$7) v',
    [id,ts,dg,owner,'ranked',JSON.stringify(result),JSON.stringify(rows)]);
};
async function fixture(p){
  const clues={schemaVersion:1,hintLayout:[{slot:1,hintType:'main_decade',displayLabel:'Decade'},{slot:2,hintType:'teams',displayLabel:'Teams'},
    {slot:3,hintType:'position',displayLabel:'Position'},{slot:4,hintType:'stats',displayLabel:'Stats'}],
    pitches:[{pitchNumber:1,canonicalPlayerId:'fixture-player-1',initials:'P1',hintValues:['2000s','Mets','SS','HR 123']}]};
  await observer.query("insert into public.custom_nine_issued_challenges(puzzle_id,schema_version,ruleset_version,canonical_player_ids,clue_snapshot,issued_at,creator_account_id,display_title) values($1,2,'points-v4',$2,$3,now(),$4,'Fixture Custom')",[p,'["fixture-player-1"]',JSON.stringify(clues),creator]);
}
async function guest(p,dg){
  const id=randomUUID();
  await observer.query("insert into public.custom_nine_attempt_states(challenge_id,browser_key_digest,attempt_id,revision,current_progression_token,terminal_at_bats,status) values($1,$2,$3,0,'guest','[]','active')",[p,dg,id]);
  return id;
}
const bind=(c,id)=>one(c,"update public.custom_nine_attempt_states set revision=1,current_progression_token='bound-next',result_account_bound=true,result_account_id=$1,result_account_verified_revision=1 where attempt_id=$2 returning attempt_id v",[owner,id]);
// Extend the disposable workflow's existing schema inside the same guarded
// runner. No application client, network database, credentials or extra package.
async function installRetirementFixtures() {
  const {readFileSync}=require('node:fs');
  const sql=file=>readFileSync(require('node:path').join(__dirname,'../supabase',file),'utf8');
  for(const file of [
    '20261224001211_account_owned_custom_drafts.sql',
    '20261227020000_custom_creator_report.sql',
    '20261227030000_creator_scorecards.sql',
    '20261227040000_creator_lineup_averages.sql',
    '20261227060000_creator_at_bat_histograms.sql',
    '20261227220000_community_publication.sql',
    '20261227220100_community_directory.sql',
    '20261227223000_community_draft_save.sql',
    '20261227230000_community_immediate.sql',
    '20261228150000_community_browse.sql',
    '20270101034004_custom_lineup_retirement.sql',
  ]) await observer.query(sql('migrations/'+file));
  await observer.query(sql('tests/custom_lineup_retirement.sql'));
  console.log('PASS isolated Custom retirement SQL and permissions');
}
async function retirementRaces() {
  await observer.query("insert into public.account_profiles(account_id,display_alias) values($1,'Fixture Creator')",[creator]);
  await a.query('set role service_role');
  await b.query('set role service_role');
  const fresh=async()=>{const id=cid();await fixture(id);return id};
  const retire=(c,p)=>one(c,`insert into public.custom_lineup_retirements(puzzle_id,owner_id)
    values($1,$2) on conflict(puzzle_id) do nothing returning puzzle_id v`,[p,creator]);
  const publish=(c,p)=>one(c,`select public.community_owner_v2($1,$2,'submit',0,'Fixture Custom','Fixture Creator')->>'state' v`,[p,creator]);
  const created=p=>r=>{if(r.error)throw r.error;assert.equal(r.value,p)};
  const exact=p=>v=>assert.equal(v,p);
  for(const kind of ['account','guest']){
    const start=(c,p)=>kind==='account'
      ? select(c,p,digest('a')).then(row=>row.attempt_id)
      : one(c,`insert into public.custom_nine_attempt_states(challenge_id,browser_key_digest,
          attempt_id,revision,current_progression_token,terminal_at_bats,status)
          values($1,$2,gen_random_uuid(),0,'guest','[]','active') returning attempt_id v`,[p,digest('b')]);
    const first=await fresh(),last=await fresh();
    let existing;
    await race(kind+' first start before retirement',c=>start(c,first),c=>retire(c,first),
      v=>{assert.ok(v);existing=v},created(first));
    assert.equal(await one(observer,'select attempt_id v from public.custom_nine_attempt_states where challenge_id=$1',[first]),existing);
    if(kind==='account')assert.equal((await select(observer,first,digest('f'))).attempt_id,existing);
    await race('retirement before '+kind+' first start',c=>retire(c,last),c=>start(c,last),exact(last),rejection('PT410'));
    assert.equal(await one(observer,'select count(*)::int v from public.custom_nine_attempt_states where challenge_id=$1',[last]),0);
  }
  const twice=await fresh(),visible=await fresh(),gone=await fresh();
  await race('concurrent retirement retry',c=>retire(c,twice),c=>retire(c,twice),exact(twice),created(undefined));
  await race('publish before retirement',c=>publish(c,visible),c=>retire(c,visible),exact('public'),created(visible));
  await race('retirement before first publication',c=>retire(c,gone),c=>publish(c,gone),exact(gone),rejection('PT410'));
  assert.equal(await one(observer,'select count(*)::int v from public.community_current where puzzle_id in ($1,$2)',[visible,gone]),0);
  // A fixed snapshot cannot use the post-lock read to establish absence.
  const stale=await fresh();
  await a.query('begin isolation level repeatable read');
  try {
    await a.query('select 1');
    await retire(b,stale);
    await assert.rejects(select(a,stale,digest('f')),{code:'40001'});
  } finally { await a.query('rollback'); }
}
(async()=>{
  observer=await connect('ib_active_observer');a=await connect('ib_active_race_a');b=await connect('ib_active_race_b');
  assert.equal(await one(observer,"select current_setting('server_version_num')::integer/10000 v"),17);
  assert.equal(await one(observer,"select count(*)::int v from auth.users"),0,'Must be a fresh disposable database');
  await installRetirementFixtures();
  ({d,ts}= (await observer.query("select (clock_timestamp() at time zone 'America/Los_Angeles')::date::text d, clock_timestamp() ts")).rows[0]);
  await observer.query('insert into auth.users(id) values($1),($2)',[owner,creator]);
  await observer.query('update public.primary_daily_signed_policy set cutover_date=$1 where singleton',[d]);
  const p=pid(),id=randomUUID(),other=randomUUID();
  await race('Primary first start',c=>advance(c,p,id,0,null,token('one')),c=>advance(c,p,other,0,null,token('other')),status('committed'),success('conflict'));
  await race('Primary same revision competing guesses',c=>advance(c,p,id,1,token('one'),token('two')),c=>advance(c,p,id,1,token('one'),token('stale')),status('committed'),success('conflict'));
  assert.equal(await one(observer,'select revision v from public.primary_daily_account_checkpoints where attempt_id=$1',[id]),2);
  for(let i=2;i<8;i++)status('committed')(await advance(observer,p,id,i,token(i===2?'two':'s'+i),token('s'+(i+1))));
  const {facts}=envelope(p,id);
  await race('Primary terminal CAS versus alternate legacy receipt',c=>advance(c,p,id,8,token('s8'),token('final'),facts,digest('a')),c=>complete(c,p,other),status('committed'),rejection('23514'));
  await race('Primary exact terminal lost-ACK receipt retry',c=>complete(c,p,id),c=>complete(c,p,id),status('created'),success('existing'));
  assert.equal(await one(observer,"select count(*)::int v from public.daily_completed_results where submission_id=$1",['primary-signed-'+id]),1);
  assert.equal(await one(observer,"select count(*)::int v from public.daily_at_bat_results where attempt_id=$1",['primary-signed-'+id]),9);
  const p2=pid(),legacy=randomUUID();
  await race('Primary legacy completion before canonical first start',c=>complete(c,p2,legacy),c=>advance(c,p2,randomUUID(),0,null,token('new')),status('created'),success('completed'));
  const p3=pid(),id3=randomUUID();
  await race('Primary canonical first start before legacy completion',c=>advance(c,p3,id3,0,null,token('new')),c=>complete(c,p3,randomUUID()),status('committed'),rejection('23514'));
  const custom=cid();await fixture(custom);let selected;
  await race('Custom simultaneous first reservation',c=>select(c,custom,digest('a')),c=>select(c,custom,digest('b')),x=>{status('ready')(x);selected=x},r=>{success('ready')(r);assert.deepEqual(r.value,selected)});
  assert.equal(await one(observer,'select count(*)::int v from public.custom_nine_attempt_states where challenge_id=$1',[custom]),1);
  const custom2=cid();await fixture(custom2);const g2=await guest(custom2,digest('c'));
  await race('Custom canonical reservation before legacy bind',c=>select(c,custom2,digest('a')),c=>bind(c,g2),status('ready'),rejection('23514'));
  const custom3=cid();await fixture(custom3);const g3=await guest(custom3,digest('c'));
  await race('Custom legacy bind before canonical selection',c=>bind(c,g3),c=>select(c,custom3,digest('a')),x=>assert.equal(x,g3),r=>{success('ready')(r);assert.equal(r.value.attempt_id,g3)});
  const custom4=cid();await fixture(custom4);const selected4=await select(observer,custom4,digest('a'));
  await race('Custom verified CAS competing writes',c=>one(c,"update public.custom_nine_attempt_states set revision=1,current_progression_token='winner',result_account_verified_revision=1 where attempt_id=$1 and revision=0 returning revision v",[selected4.attempt_id]),c=>one(c,"update public.custom_nine_attempt_states set revision=1,current_progression_token='loser',result_account_verified_revision=1 where attempt_id=$1 and revision=0 returning revision v",[selected4.attempt_id]),x=>assert.equal(String(x),'1'),r=>{if(r.error)throw r.error;assert.equal(r.value,undefined)});
  await retirementRaces();
  console.log('PASS 17 independent transaction races, verified actual lock waits, no duplicate canonical result');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await Promise.all(clients.map(c=>c.end().catch(()=>{})))});
