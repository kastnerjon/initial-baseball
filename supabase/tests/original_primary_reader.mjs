// Invoked only by the existing disposable seal harness, after its legacy proofs.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
export async function testOriginalPrimaryReader({q, session, waitBlocked}) {
  const today = q("select (clock_timestamp() at time zone 'America/Los_Angeles')::date");
  const day = n => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0,10);
  const num = d => (Date.parse(d)-Date.parse('2026-04-27'))/86400000+1;
  const ids = Array.from({length:9},(_,i)=>'reader-fixture-'+(i+1));
  const roster = JSON.stringify(ids.map((canonicalPlayerId,i)=>({slot:i+1,canonicalPlayerId,source:'manual'})));
  const clues = JSON.stringify({schemaVersion:1,hintLayout:[1,2,3,4],pitches:ids.map((canonicalPlayerId,i)=>({pitchNumber:i+1,canonicalPlayerId}))});
  const insert = (d,status='draft') => "insert into public.daily_editorial_puzzles(id,puzzle_date,puzzle_number,status,selections,created_at,created_by,updated_at,updated_by,scheduled_at,scheduled_by) values ('daily-"+d+"-v1','"+d+"',"+num(d)+",'"+status+"','"+roster+"',clock_timestamp(),'qa',clock_timestamp(),'qa',"+(status==='draft'?"null,null":"clock_timestamp(),'qa'")+")";
  const read = d => "select public.read_authoritative_original_primary('"+d+"');";
  const service = s => q('set role service_role; '+s);
  const deny = (sql,msg) => assert.throws(()=>service(sql),e=>e.stderr?.toString().includes(msg));
  const a=session('primary-fence-writer'),b=session('primary-fence-reader');
  assert.equal(JSON.parse(service(read(today))).editorial,null);
  await a.run('begin; set local role service_role; '+insert(today)+';');
  const held=b.run('set role service_role; '+read(today));
  await waitBlocked('primary-fence-reader');
  assert.equal(JSON.parse(service(read(day(-1)))).editorial,null);
  await a.run('commit;');
  assert.equal(JSON.parse(await held).editorial.status,'draft');

  // Same-day legacy owner reset remains supported, but stale intent may not
  // convert a draft into an active lineup after Pacific midnight.
  const schedule = "update public.daily_editorial_puzzles set status='scheduled',revision=revision+1,scheduled_at=clock_timestamp(),scheduled_by='qa',updated_at=clock_timestamp(),updated_by='qa' where puzzle_date='"+today+"'";
  deny(schedule.replace("updated_at=clock_timestamp()","updated_at=clock_timestamp()-interval '2 days'"),'Primary date has rolled over');
  await a.run('begin; set local role service_role; '+schedule+';');
  const scheduled=b.run(read(today));
  await waitBlocked('primary-fence-reader');
  await a.run('commit;');
  assert.equal(JSON.parse(await scheduled).editorial.status,'scheduled');

  const edit = "update public.daily_editorial_puzzles set revision=revision+1,updated_at=clock_timestamp(),selections=jsonb_set(selections,'{0,canonicalPlayerId}','\"changed\"') where puzzle_date='"+today+"'";
  await a.run('begin;set local role service_role;'+edit+';');
  const rolled=b.run(read(today));await waitBlocked('primary-fence-reader');
  await a.run('rollback;');
  assert.equal(JSON.parse(await rolled).editorial.selections[0].canonicalPlayerId,ids[0]);
  // Readers do not lock rows, and a conflicting writer fails rather than
  // waiting with a tuple lock and inverting the lock order.
  await a.run('begin;set local role service_role;'+read(today));
  deny(edit,'Primary date busy');
  await a.run('commit;');
  service(edit+';');
  assert.equal(JSON.parse(service(read(today))).editorial.selections[0].canonicalPlayerId,'changed');
  deny("delete from public.daily_editorial_puzzles where puzzle_date='"+today+"'",'Released primary date cannot be removed');
  deny(insert(day(-2),'scheduled'),'Primary date has rolled over');
  deny(read(day(1)),'Primary date not released');
  deny("begin isolation level repeatable read; "+read(today),'Invalid primary read');
  for(const role of ['anon','authenticated']) assert.throws(()=>q('set role '+role+'; '+read(today)),e=>e.stderr?.toString().includes('permission denied'));

  // A historical sealed fixture is installed only in disposable PG as owner
  // to represent a legitimate seal made before today. No production/test
  // clock override is shipped. Test actual join, not a mocked receipt.
  const h=day(-3), k='daily-'+h+'-editorial-12345678';
  q("alter table public.daily_editorial_puzzles disable trigger a_guard_original_primary_date; "+insert(h,'scheduled')+"; alter table public.original_primary_snapshots disable trigger check_original_primary; insert into public.original_primary_snapshots(puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot,issued_at) values ('"+h+"',"+num(h)+",'"+k+"','points-v4',0,'"+clues+"','"+day(-4)+"T12:00:00Z'); alter table public.original_primary_snapshots enable trigger check_original_primary;");
  assert.equal(JSON.parse(service(read(h))).receipt,null,'Staging never grants authority');
  q("alter table public.daily_editorial_puzzles disable trigger guard_sealed_original_primary; update public.daily_editorial_puzzles set sealed_snapshot_date='"+h+"',revision=1 where puzzle_date='"+h+"'; alter table public.daily_editorial_puzzles enable trigger guard_sealed_original_primary; alter table public.daily_editorial_puzzles enable trigger a_guard_original_primary_date;");
  const sealed=JSON.parse(service(read(h)));
  assert.equal(sealed.editorial.sealed_snapshot_date,h);
  assert.equal(sealed.receipt.puzzle_id,k);
  assert.equal(sealed.receipt.editorial_revision,0);
  assert.equal(JSON.parse(service(read(today))).receipt,null);
  assert.ok(Date.parse(sealed.observed_at)>Date.parse(today)-86400000);
  // Future date move fences both old and new keys. Neither read is eligible.
  service(insert(day(10))+';');
  await a.run("begin;set local role service_role; update public.daily_editorial_puzzles set puzzle_date='"+day(11)+"',id='daily-"+day(11)+"-v1',puzzle_number="+num(day(11))+" where puzzle_date='"+day(10)+"';");
  for(const d of [day(10),day(11)]) assert.equal(q("select pg_try_advisory_xact_lock_shared(736589,date '"+d+"'-date '2000-01-01')"),'f');
  await a.run('rollback;');
  for(const d of [day(10),day(11)]) assert.equal(q("select pg_try_advisory_xact_lock_shared(736589,date '"+d+"'-date '2000-01-01')"),'t');
  a.close(); b.close();
  console.log('Authoritative primary reader PASS: held absent insert/schedule/edit rollback, same-day/stale intent, reader-first conflict, historical seal join, future/public denial, date move.');
}

export async function testOriginalPrimaryReaderHttp({q,session,request,ok}) {
  const today=q("select (clock_timestamp() at time zone 'America/Los_Angeles')::date");
  const prev=new Date(Date.parse(today)-3*86400000).toISOString().slice(0,10);
  const path='/rpc/read_authoritative_original_primary';
  const read=d=>ok(path,'POST',{p_date:d});
  assert.equal((await read(today)).receipt,null);
  assert.equal((await read(prev)).editorial.sealed_snapshot_date,prev);
  for(const role of ['anon','authenticated']) assert.ok([401,403,404].includes((await request(path,'POST',{p_date:today},role)).status));
  const a=session('primary-http-holder');
  await a.run("begin;set local role service_role; update public.daily_editorial_puzzles set updated_at=clock_timestamp(),revision=revision+1 where puzzle_date='"+today+"';");
  const pending=read(today);
  let blocked=false;
  for(let i=0;i<60;i++){
    if(Number(q("select count(*) from pg_stat_activity where wait_event_type='Lock' and wait_event='advisory'"))>0){blocked=true;break;}
    await delay(25);
  }
  assert.ok(blocked,'native HTTP must wait on same date');
  assert.equal((await read(prev)).receipt.puzzle_date,prev);
  const before=Date.now();
  await delay(50);
  await a.run('commit;');
  const observed=await pending;
  assert.ok(Date.parse(observed.observed_at)>=before);
  assert.equal(observed.editorial.revision,3);
  a.close();
  console.log('Authoritative primary reader PostgREST PASS: coherent seal, public denial, same-date lock, unrelated-date read, post-wait wall clock.');
}
