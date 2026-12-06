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
  console.log('Automatic primary release native proof PASS: disabled/mismatch, roles, deferred activation race, stale/future denial, rollback, concurrent retry and receipt.');
}
