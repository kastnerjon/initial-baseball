// Native disposable PostgreSQL only. Do not run against hosted databases.
import assert from 'node:assert/strict';

export async function testPreparedPrimary({q,session}) {
  const today=q("select (clock_timestamp() at time zone 'America/Los_Angeles')::date");
  const day=n=>new Date(Date.parse(today)+n*86400000).toISOString().slice(0,10);
  const date=day(3), number=90000;
  const service=sql=>q('set role service_role; '+sql);
  const deny=(sql,message)=>assert.throws(()=>service(sql),e=>e.stderr?.toString().includes(message));
  const roster=Array.from({length:9},(_,i)=>({slot:i+1,canonicalPlayerId:'prepared-fixture-'+(i+1),source:'manual'}));
  const id='daily-'+date+'-editorial-12345678';
  const snapshot=(revision, selections=roster)=>({
    schemaVersion:1,puzzleId:id,puzzleDate:date,puzzleNumber:number,editorialRevision:revision,rulesetVersion:'points-v4',
    clueSnapshot:{schemaVersion:1,hintLayout:['main_decade','teams','position','stats'].map((hintType,i)=>({slot:i+1,hintType,displayLabel:'Hint '+(i+1)})),
      pitches:selections.map(({slot,canonicalPlayerId})=>({pitchNumber:slot,canonicalPlayerId,initials:'AA',hintValues:['a','b','c','d']}))},
  });
  const json=value=>"'"+JSON.stringify(value)+"'::jsonb";
  const insert=(value)=>"insert into public.daily_editorial_puzzles(id,puzzle_date,puzzle_number,status,selections,created_at,created_by,updated_at,updated_by,scheduled_at,scheduled_by,prepared_snapshot) values ('daily-"+date+"-v1','"+date+"',"+number+",'scheduled',"+json(roster)+",now(),'qa',now(),'qa',now(),'qa',"+(value===null?'null':json(value))+");";
  const inspect=()=>JSON.parse(service("select prepared_snapshot from public.daily_editorial_puzzles where puzzle_date='"+date+"'"));
  const edit=(value,selections=roster)=>"update public.daily_editorial_puzzles set revision=revision+1,updated_at=now(),selections="+json(selections)+",prepared_snapshot="+json(value)+" where puzzle_date='"+date+"';";
  assert.equal(service('select public.original_primary_prepared_cutoff()'),'');
  deny(insert(snapshot(0)),'Prepared primary policy mismatch');
  deny("update private.original_primary_release_policy set release_mode='prepared'",'permission denied');
  for(const role of ['anon','authenticated']) {
    assert.throws(()=>q('set role '+role+'; select prepared_snapshot from public.daily_editorial_puzzles'),e=>e.stderr?.toString().includes('permission denied'));
    assert.throws(()=>q('set role '+role+'; select public.original_primary_prepared_cutoff()'),e=>e.stderr?.toString().includes('permission denied'));
  }
  q("update private.original_primary_release_policy set release_mode='prepared',required_from='"+date+"'");
  assert.equal(service('select public.original_primary_prepared_cutoff()'),date);
  deny(insert(null),'Prepared primary snapshot mismatch');
  deny(insert(snapshot(1)),'Prepared primary snapshot mismatch');
  const invalid=snapshot(0);
  invalid.clueSnapshot.pitches[0].hintValues.pop();
  deny(insert(invalid),'Prepared primary clue mismatch');
  const wrongRoster=snapshot(0);
  wrongRoster.clueSnapshot.pitches[0].canonicalPlayerId='unapproved';
  deny(insert(wrongRoster),'Prepared primary clue mismatch');
  service(insert({...snapshot(0),preparedAt:'1900-01-01T00:00:00Z'}));
  const first=inspect();
  assert.deepEqual({...first,preparedAt:undefined},{...snapshot(0),preparedAt:undefined});
  assert.ok(Date.parse(first.preparedAt)>Date.parse(today)-86400000);
  assert.ok(Date.parse(first.preparedAt)<Date.parse(date));
  deny("update public.daily_editorial_puzzles set revision=revision+1 where puzzle_date='"+date+"';",'Prepared primary snapshot mismatch');
  const changed=roster.map((s,i)=>i===0?{...s,canonicalPlayerId:'replacement'}:s);
  deny(edit(snapshot(1),changed),'Prepared primary clue mismatch');
  const replacement={...snapshot(1,changed),puzzleId:'daily-'+date+'-editorial-87654321'};
  service(edit(replacement,changed));
  const saved=inspect();
  assert.deepEqual({...saved,preparedAt:undefined},{...replacement,preparedAt:undefined});
  q('begin; set local role service_role; '+edit(snapshot(2))+' rollback;');
  assert.deepEqual(inspect(),saved);
  deny("insert into public.original_primary_snapshots(puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot) values ('"+date+"',"+number+",'"+id+"','points-v4',1,"+json(saved.clueSnapshot)+");",'Prepared primary cannot create a release receipt');
  deny("insert into public.permanent_daily_issued_puzzles(series_version,puzzle_date) values ('archive-beta-v1','"+date+"')",'Covered primary cannot issue an archive beta copy');
  // Run both cutovers without a release write. The simulated clock exists
  // only in a rolled-back local transaction, never in hosted environments.
  const rebind=`begin; do $$
    declare definition text;
    begin
      for definition in select pg_get_functiondef(p.oid) from pg_proc p
        join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
        and p.proname in ('guard_original_primary_date','guard_forward_primary_release_write',
          'read_authoritative_original_primary','guard_prepared_primary','guard_prepared_primary_commit',
          'release_original_primary')
      loop execute replace(definition,'clock_timestamp()',
        'current_setting(''initial_baseball_test.clock'')::timestamptz'); end loop;
    end $$; set local role service_role;`;
  const move=(d,offset)=>`select set_config('initial_baseball_test.clock',
    ((date '${d}'::timestamp at time zone 'America/Los_Angeles') ${offset})::text,true);`;
  const reader="select public.read_authoritative_original_primary('"+date+"')";
  const cutover=session('prepared-primary-cutover');
  try {
    await cutover.run(rebind);
    await cutover.run(move(date,"- interval '1 second'"));
    await cutover.run("do $$ begin perform public.read_authoritative_original_primary('"+date+"'); raise exception 'Future unexpectedly readable'; exception when invalid_parameter_value then if sqlerrm<>'Primary date not released' then raise; end if; end $$;");
    await cutover.run(move(date,"+ interval '1 second'"));
    const released=JSON.parse(await cutover.run(reader+';'));
    assert.equal(released.prepared_from,date);
    assert.equal(released.receipt,null);
    assert.equal(released.editorial.sealed_snapshot_date,null);
    assert.deepEqual(released.editorial.prepared_snapshot,saved);
    await cutover.run("do $$ begin "+edit({...replacement,editorialRevision:2},changed)+" raise exception 'Released edit unexpectedly accepted'; exception when invalid_parameter_value then if sqlerrm not in ('Prepared primary is immutable after release','Primary date has rolled over') then raise; end if; end $$;");
    const oldRelease="select public.release_original_primary('"+date+"',"+number+",'"+saved.puzzleId+"',1,"+json(saved.clueSnapshot)+",'"+date+"');";
    await cutover.run("do $$ begin "+oldRelease.replace('select public.','perform public.')+" raise exception 'Unexpected release receipt'; exception when invalid_parameter_value then if sqlerrm<>'Prepared primary cannot create a release receipt' then raise; end if; end $$;");
    await cutover.run(move(day(4),"+ interval '1 second'"));
    assert.deepEqual(JSON.parse(await cutover.run(reader+';')).editorial.prepared_snapshot,saved);
    await cutover.run('rollback;');
  } finally {cutover.close();}
  // A writer that starts before the date boundary and reaches the ordinary
  // deferred check after midnight cannot commit either content or revision.
  const held=session('prepared-primary-held-writer');
  await held.run(rebind);
  await held.run(move(date,"- interval '1 second'"));
  await held.run(edit({...replacement,editorialRevision:2},changed));
  await held.run(move(date,"+ interval '1 second'"));
  await assert.rejects(held.run('commit;'),/Permanent primary release boundary|Prepared primary commit boundary/);
  assert.deepEqual(inspect(),saved);
  // Isolate the prepared deferred guard from the earlier legacy midnight fence.
  const policyHeld=session('prepared-primary-policy-held');
  try {
    await policyHeld.run(rebind);
    await policyHeld.run(move(date,"- interval '1 second'"));
    await policyHeld.run(edit({...replacement,editorialRevision:2},changed));
    q("update private.original_primary_release_policy set release_mode='release' where singleton");
    await assert.rejects(policyHeld.run('commit;'),/Prepared primary commit boundary/);
  } finally {
    policyHeld.close();
    q("update private.original_primary_release_policy set release_mode='prepared' where singleton");
  }
  assert.deepEqual(inspect(),saved);
  assert.equal(service("select revision from public.daily_editorial_puzzles where puzzle_date='"+date+"'"),'1');
  assert.equal(q("select count(*) from public.original_primary_snapshots where puzzle_date='"+date+"'"),'0');
  // Revision approval is valid only for the exact still-current scheduled row.
  const lease=q('select gen_random_uuid()');
  const batch=q('select gen_random_uuid()');
  const expectedRevision=1;
  const selections=roster.map(selection=>({...selection,source:'manual'}));
  const revised={
    id:'daily-'+date+'-v1', puzzle_date:date, puzzle_number:number, status:'scheduled',
    revision:2, selections, updated_at:new Date().toISOString(), updated_by:'chatops:assistant',
    prepared_snapshot:snapshot(2),
  };
  const request={puzzleDate:date,expectedRevision,schedule:true,canonicalPlayerIds:roster.map(s=>s.canonicalPlayerId)};
  const reviewed={puzzleDate:date,puzzleNumber:number,recordId:revised.id,expectedRevision,selections,
    preparedDigest:'a'.repeat(64)};
  q("insert into private.daily_batch_items(batch,position,kind,requested,reviewed,lease,lease_until) values ('"
    +batch+"',1,'primary',"+json(request)+","+json(reviewed)+",'"+lease+"',clock_timestamp()+interval '2 minutes')");
  const finish=value=>"select public.finish_primary_daily_revision('"+lease+"',"+json(value)+")";
  assert.equal(service(finish(revised)),'f');
  q("select private.approve_primary_daily_schedule('"+batch+"',private.daily_batch_report('"+batch+"')->>'reviewDigest')");
  deny(finish({...revised,revision:3}),'Primary revision approval mismatch');
  deny(finish({...revised,prepared_snapshot:null}),'Primary revision approval mismatch');
  deny(finish({...revised,selections:changed}),'Primary revision approval mismatch');
  assert.equal(inspect().editorialRevision,1);
  assert.equal(service(finish(revised)),'t');
  assert.deepEqual(inspect().clueSnapshot,snapshot(2).clueSnapshot);
  assert.equal(inspect().editorialRevision,2);
  assert.equal(q("select primary_record_id from private.daily_batch_items where batch='"+batch+"'"),revised.id);
  assert.equal(service(finish(revised)),'f');
  assert.equal(q("select has_function_privilege('anon','public.finish_primary_daily_revision(uuid,jsonb)','execute')"
    +" or has_function_privilege('authenticated','public.finish_primary_daily_revision(uuid,jsonb)','execute')"),'f');
  const staleLease=q('select gen_random_uuid()');
  const staleBatch=q('select gen_random_uuid()');
  q("insert into private.daily_batch_items(batch,position,kind,requested,reviewed,lease,lease_until) values ('"
    +staleBatch+"',1,'primary',"+json(request)+","+json(reviewed)+",'"+staleLease+"',clock_timestamp()+interval '2 minutes')");
  q("select private.approve_primary_daily_schedule('"+staleBatch+"',private.daily_batch_report('"+staleBatch+"')->>'reviewDigest')");
  deny(finish(revised).replace(lease,staleLease),'Scheduled primary revision changed');
  assert.equal(inspect().editorialRevision,2);
  assert.equal(q("select primary_record_id from private.daily_batch_items where batch='"+staleBatch+"'"),'');
  console.log('Prepared primary native proof PASS: ACL, policy, exact revision/roster, old writers, no release receipt, zero-write cutovers and deferred boundary.');
}
