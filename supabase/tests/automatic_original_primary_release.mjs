// Actual migration proof, only in the existing disposable native PostgreSQL harness.
import assert from 'node:assert/strict';
export async function testAutomaticPrimaryRelease({q, session, waitBlocked}) {
  const today = q("select (clock_timestamp() at time zone 'America/Los_Angeles')::date");
  const day = n => new Date(Date.parse(today) + n * 86400000).toISOString().slice(0,10);
  const service = s => q('set role service_role; '+s);
  const deny = (sql,msg) => assert.throws(()=>service(sql),e=>e.stderr?.toString().includes(msg));
  const read = d => JSON.parse(service("select public.read_authoritative_original_primary('"+d+"')"));
  const config = d => q("update private.original_primary_release_policy set required_from="+(d?"date '"+d+"'":"null"));
  const row = read(today).editorial;
  const clues = JSON.stringify({schemaVersion:1,hintLayout:[1,2,3,4],pitches:row.selections.map(s=>({pitchNumber:s.slot,canonicalPlayerId:s.canonicalPlayerId}))});
  const id = 'daily-'+today+'-editorial-12345678';
  const release = (d=today,rev=row.revision,cutoff=today,payload=clues) =>
    "select public.release_original_primary('"+d+"',"+row.puzzle_number+",'"+id+"',"+rev+",'"+payload+"','"+cutoff+"');";
  const edit = "update public.daily_editorial_puzzles set revision=revision+1,updated_at=clock_timestamp(),selections=jsonb_set(selections,'{0,canonicalPlayerId}','\"changed-again\"') where puzzle_date='"+today+"';";
  assert.equal(read(today).required_from,null);
  assert.equal(service(release()),'conflict');
  deny("update private.original_primary_release_policy set required_from=current_date",'permission denied');
  for (const role of ['anon','authenticated']) {
    assert.throws(()=>q('set role '+role+'; '+release()),e=>e.stderr?.toString().includes('permission denied'));
    assert.throws(()=>q('set role '+role+'; select public.original_primary_release_cutoff()'),e=>e.stderr?.toString().includes('permission denied'));
  }
  // Force the deferred check to evaluate an edit whose policy changed after its
  // statement. This is a deterministic activation-race proof, not a real midnight.
  const writer=session('automatic-primary-writer');
  await writer.run('begin; set local role service_role; '+edit);
  config(today);
  await assert.rejects(writer.run('commit;'),/Permanent primary release boundary/);
  assert.equal(read(today).editorial.revision,row.revision);
  assert.equal(read(today).required_from,today);
  deny(edit,'Permanent primary release boundary');
  const tomorrow = day(1);
  const roster = JSON.stringify(row.selections);
  service("insert into public.daily_editorial_puzzles(id,puzzle_date,puzzle_number,status,selections,created_at,created_by,updated_at,updated_by,scheduled_at,scheduled_by) values ('daily-"+tomorrow+"-v1','"+tomorrow+"',"+(row.puzzle_number+1)+",'scheduled','"+roster+"',now(),'qa',now(),'qa',now(),'qa')");
  deny("update public.daily_editorial_puzzles set status='published',revision=revision+1,published_at=now(),published_by='qa' where puzzle_date='"+tomorrow+"'",'Governed primary must remain scheduled until release');
  // BEFORE INSERT guard rejects even before the rest of the beta row constraints.
  deny("insert into public.permanent_daily_issued_puzzles(series_version,puzzle_date) values ('archive-beta-v1','"+today+"')",'Covered primary cannot issue an archive beta copy');
  assert.equal(service(release(day(1))),'conflict');
  assert.equal(service(release(today,row.revision,day(1))),'conflict');
  assert.equal(service(release(today,row.revision+1)),'conflict');
  assert.equal(service(release(day(-1))),'conflict');
  q('begin; set local role service_role; '+release()+' rollback;');
  assert.equal(read(today).receipt,null);
  const a=session('automatic-primary-release-a'), b=session('automatic-primary-release-b');
  assert.equal(await a.run('begin; set local role service_role; '+release()),'created');
  const pending=b.run('set role service_role; '+release());
  await waitBlocked('automatic-primary-release-b');
  const owner=session('automatic-primary-policy-owner');
  const policyWrite=owner.run("update private.original_primary_release_policy set required_from='"+today+"';");
  await waitBlocked('automatic-primary-policy-owner');
  await a.run('commit;');
  await policyWrite;
  assert.equal(await pending,'existing');
  owner.close();
  const sealed=read(today);
  assert.equal(sealed.editorial.sealed_snapshot_date,today);
  assert.equal(sealed.editorial.revision,row.revision+1);
  assert.equal(sealed.receipt.issuance_mode,'release');
  assert.equal(sealed.receipt.editorial_revision,row.revision);
  assert.deepEqual(sealed.receipt.clue_snapshot,JSON.parse(clues));
  assert.equal(service(release()),'existing');
  assert.equal(service(release(today,row.revision,today,clues.replace('reader-fixture-2','bad'))),'conflict');
  deny("delete from public.daily_editorial_puzzles where puzzle_date='"+today+"';",'Released primary date cannot be removed');
  assert.equal(q("select count(*) from public.original_primary_snapshots where puzzle_date='"+today+"'"),'1');
  // Audit transitions leave the receipt and all content immutable.
  service("update public.daily_editorial_puzzles set status='published',revision=revision+1,published_at=now(),published_by='qa' where puzzle_date='"+today+"'");
  service("update public.daily_editorial_puzzles set status='archived',revision=revision+1,archived_at=now(),archived_by='qa' where puzzle_date='"+today+"'");
  assert.deepEqual(read(today).receipt,sealed.receipt);
  a.close(); b.close();
  await testSimulatedCutovers({ session, today, tomorrow, day, clues });
  console.log('Automatic primary release native proof PASS: disabled/mismatch, roles, deferred activation race, stale/future denial, rollback, concurrent retry and receipt.');
}

// Rebind clock reads only inside a rolled-back transaction in the fresh native
// test database. The installed migration and every hosted clock stay untouched.
async function testSimulatedCutovers({ session, today, tomorrow, day, clues }) {
  const rollover = session('simulated-primary-cutovers');
  try {
    await rollover.run(`begin;
      do $$
      declare definition text;
      begin
        for definition in
          select pg_get_functiondef(p.oid)
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname in (
            'guard_original_primary_snapshot', 'guard_sealed_original_primary_editorial',
            'guard_original_primary_date', 'read_authoritative_original_primary',
            'guard_forward_primary_release_write', 'release_original_primary'
          )
        loop
          execute replace(definition, 'clock_timestamp()',
            'current_setting(''initial_baseball_test.clock'')::timestamptz');
        end loop;
      end $$;
      set local role service_role;`);
    // Derive midnight in PostgreSQL so changes in Pacific UTC offset need no
    // fixture adjustments. Advance the effective time without sleeping.
    const move = (date, offset) => rollover.run(`select set_config(
      'initial_baseball_test.clock',
      ((date '${date}'::timestamp at time zone 'America/Los_Angeles') ${offset})::text,
      true);`);
    const read = async () => JSON.parse(await rollover.run(
      `select public.read_authoritative_original_primary('${tomorrow}');`));
    await move(tomorrow, "- interval '1 second'");
    await rollover.run(`do $clock_check$ begin
      perform public.read_authoritative_original_primary('${tomorrow}');
      raise exception 'Future puzzle unexpectedly readable';
    exception when invalid_parameter_value then
      if sqlerrm <> 'Primary date not released' then raise; end if;
    end $clock_check$;`);
    const fixture = JSON.parse(await rollover.run(`select to_jsonb(e)
      from public.daily_editorial_puzzles e where puzzle_date = '${tomorrow}';`));
    const id = 'daily-' + tomorrow + '-editorial-12345678';
    const release = `select public.release_original_primary('${tomorrow}',
      ${fixture.puzzle_number},'${id}',${fixture.revision},'${clues}','${today}');`;
    assert.equal(await rollover.run(release), 'conflict');

    await move(tomorrow, "+ interval '1 second'");
    assert.equal(await rollover.run(release), 'created');
    const released = await read();
    assert.equal(released.receipt.puzzle_id, id);
    assert.deepEqual(released.receipt.clue_snapshot, JSON.parse(clues));
    assert.equal(released.editorial.sealed_snapshot_date, tomorrow);

    await move(day(2), "+ interval '1 second'");
    assert.deepEqual((await read()).receipt, released.receipt);
    await rollover.run('rollback;');
    console.log('Simulated Pacific cutovers PASS: future release denied, exact release admitted, original receipt and clues retained the following day.');
  } finally {
    rollover.close();
  }
}
