// Actual sealing migration against disposable native PostgreSQL only; run using pg_virtualenv.
// Never point at hosted QA or production. No secrets or network clients needed.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, readdirSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { testOriginalPrimaryReader, testOriginalPrimaryReaderHttp } from './original_primary_reader.mjs';
import { testPostgrest } from './original_primary_seal_postgrest.mjs';
import { testAutomaticPrimaryRelease } from './automatic_original_primary_release.mjs';
import { testPreparedPrimary } from './prepared_primary.mjs';

assert.equal(process.env.IB_DISPOSABLE_SEAL_PROOF, '1');
assert.ok(process.env.PGHOST === 'localhost' || process.env.PGHOST === '127.0.0.1'
  || process.env.PGHOST?.startsWith('/'), 'Require local pg_virtualenv');
assert.ok(process.env.PGPORT, 'Require ephemeral cluster port');
assert.ok(!process.env.PGSERVICE && !process.env.PGSERVICEFILE, 'No external service configuration');
const root = new URL('../', import.meta.url);
const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1'];
process.env.PGOPTIONS = '-c statement_timeout=20000 -c lock_timeout=12000';
const q = (sql) => execFileSync('psql', [...args, '-c', sql], { encoding: 'utf8' }).trim();
const file = (url) => execFileSync('psql', args, { input: readFileSync(url), encoding: 'utf8' });
const denied = (sql, message) => {
  assert.throws(() => q('set role service_role; ' + sql), error =>
    error.stderr?.toString().includes(message));
};
assert.equal(q("select count(*) from pg_tables where schemaname='public'"), '0', 'Require fresh database');
q("create role anon; create role authenticated; create role service_role bypassrls; create schema net; create table net.sent(url text,body jsonb,timeout_ms int); create function net.http_post(url text,body jsonb,timeout_milliseconds int) returns bigint language sql as $$insert into net.sent values ($1,$2,$3) returning 1::bigint$$;");
const versions = /^(20260721143000|20260923021950|20260925012000|20260929155000|20261013160000|20261105221000|20261105233000|20261115192342|20261204010000|20261204175000|20261204200000|20261205190000)_/;
for (const f of readdirSync(new URL('migrations/',root)).sort().filter(f => versions.test(f)))
  file(new URL('migrations/' + f, root));
// Reproduce broad table grants actually found in isolated QA before installing proof.
q('grant all on public.daily_editorial_puzzles to service_role');
const migration = new URL('migrations/20261205210921_seal_original_primary.sql', root);
const install = () => execFileSync('psql', [...args, '--single-transaction', '-f', migration.pathname], { encoding: 'utf8' });
// A grant inherited through another role must abort the whole installation.
q('create role unexpected_editorial_grant; grant truncate on public.daily_editorial_puzzles to unexpected_editorial_grant; grant unexpected_editorial_grant to service_role');
assert.throws(install, error => error.stderr?.toString().includes('Unexpected inherited editorial privileges'));
assert.equal(q("select count(*) from information_schema.columns where table_schema='public' and table_name='daily_editorial_puzzles' and column_name='sealed_snapshot_date'"), '0');
assert.equal(q("select to_regprocedure('public.seal_original_primary(date,integer,text,integer,jsonb,text)') is null"), 't');
for (const permission of ['UPDATE','TRUNCATE','TRIGGER']) assert.equal(q("select has_table_privilege('service_role','public.daily_editorial_puzzles','"+permission+"')"), 't');
q('revoke unexpected_editorial_grant from service_role; revoke truncate on public.daily_editorial_puzzles from unexpected_editorial_grant; drop role unexpected_editorial_grant');
install();
assert.equal(q("select has_function_privilege('anon','public.seal_original_primary(date,integer,text,integer,jsonb,text)','execute') or has_function_privilege('authenticated','public.seal_original_primary(date,integer,text,integer,jsonb,text)','execute') or has_column_privilege('service_role','public.daily_editorial_puzzles','sealed_snapshot_date','update') or has_table_privilege('service_role','public.daily_editorial_puzzles','truncate') or has_table_privilege('service_role','public.daily_editorial_puzzles','trigger')"), 'f');
assert.equal(q("select has_function_privilege('service_role','public.seal_original_primary(date,integer,text,integer,jsonb,text)','execute') and has_column_privilege('service_role','public.daily_editorial_puzzles','selections','update')"), 't');

// Actual role-level ACL checks, not only metadata: no clue or editorial reads or RPC invocation.
for (const role of ['anon','authenticated']) {
  for (const table of ['daily_editorial_puzzles','original_primary_snapshots']) {
    assert.throws(() => q('set role '+role+'; select * from public.'+table), e => e.stderr?.toString().includes('permission denied'));
  }
  assert.throws(() => q("set role "+role+"; select public.seal_original_primary(null,null,null,null,null,null)"), e => e.stderr?.toString().includes('permission denied'));
}
for (const operation of ['update public.original_primary_snapshots set editorial_revision=1','delete from public.original_primary_snapshots','truncate public.original_primary_snapshots']) denied(operation,'permission denied');
// Re-run the existing schedule and snapshot rollback contracts against the installed schema.
file(new URL('tests/primary_daily_batch_schedule.sql', root));
file(new URL('tests/original_primary_snapshots.sql', root));
assert.equal(q('select count(*) from public.original_primary_snapshots'), '0');

const date = n => '2098-01-' + String(n).padStart(2, '0');
const num = n => 70000 + n;
const ids = Array.from({length:9},(_,i)=>'fixture-'+(i+1));
const roster = JSON.stringify(ids.map((canonicalPlayerId,i)=>({slot:i+1,canonicalPlayerId,source:'manual'})));
const clues = JSON.stringify({schemaVersion:1,hintLayout:[1,2,3,4],pitches:ids.map((canonicalPlayerId,i)=>({pitchNumber:i+1,canonicalPlayerId}))});
const id = n => 'daily-' + date(n) + '-editorial-12345678';
function schedule(n) {
  q("set role service_role; insert into public.daily_editorial_puzzles(id,puzzle_date,puzzle_number,status,selections,created_at,created_by,updated_at,updated_by,scheduled_at,scheduled_by) values ('daily-"+date(n)+"-v1','"+date(n)+"',"+num(n)+",'scheduled','"+roster+"',now(),'qa',now(),'qa',now(),'qa')");
}
const seal = (n, rev=0, payload=clues) => "select public.seal_original_primary('"+date(n)+"',"+num(n)+",'"+id(n)+"',"+rev+",'"+payload+"','qa');";
const inspect = n => q("select revision||':'||coalesce(sealed_snapshot_date::text,'unsealed') from public.daily_editorial_puzzles where puzzle_date='"+date(n)+"'");
const edit = n => "update public.daily_editorial_puzzles set revision=revision+1,selections=jsonb_set(selections,'{0,canonicalPlayerId}','\"replacement\"') where puzzle_date='"+date(n)+"' and revision=0 returning revision;";
const runSeal = (n, rev, payload) => q('set role service_role; '+seal(n,rev,payload));
for (let n=1;n<=9;n++) schedule(n);
// Destructive table-wide operations are never an application capability.
denied('truncate public.daily_editorial_puzzles', 'permission denied');
q("set role service_role; delete from public.daily_editorial_puzzles where puzzle_date='"+date(8)+"'");
assert.equal(inspect(8), '');
// Staged receipt alone does not freeze old schedules.
q("set role service_role; insert into public.original_primary_snapshots(puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot) values ('"+date(1)+"',"+num(1)+",'"+id(1)+"','points-v4',0,'"+clues+"')");
assert.equal(q('set role service_role; '+edit(1)), '1');
assert.equal(inspect(1), '1:unsealed');
assert.equal(q("set role service_role; select id||':'||revision from public.daily_editorial_puzzles where puzzle_date='"+date(1)+"'"), 'daily-'+date(1)+'-v1:1');
assert.equal(runSeal(1), 'conflict');
// Staged receipts must satisfy the same canonical editorial identity as fresh inserts.
q("set role service_role; insert into public.original_primary_snapshots(puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot) values ('"+date(9)+"',"+num(9)+",'"+id(9)+"','points-v4',0,'"+clues+"')");
q("set role service_role; update public.daily_editorial_puzzles set id='noncanonical' where puzzle_date='"+date(9)+"'");
assert.equal(runSeal(9), 'conflict');
assert.equal(inspect(9), '0:unsealed');
// Restore the canonical record and prove staged-receipt recovery, including rollback.
q("set role service_role; update public.daily_editorial_puzzles set id='daily-"+date(9)+"-v1' where puzzle_date='"+date(9)+"'");
q("begin; set local role service_role; "+seal(9)+" rollback;");
assert.equal(inspect(9), '0:unsealed');
assert.equal(q("select count(*) from public.original_primary_snapshots where puzzle_date='"+date(9)+"'"), '1');
assert.equal(runSeal(9), 'created');
assert.equal(runSeal(9), 'existing');
assert.equal(inspect(9), '1:'+date(9));
assert.equal(runSeal(2), 'created');
assert.equal(inspect(2), '1:'+date(2));
assert.equal(runSeal(2), 'existing');
assert.equal(runSeal(2,1), 'conflict');
assert.equal(runSeal(2,0,clues.replace('fixture-1','different')), 'conflict');
denied("update public.daily_editorial_puzzles set sealed_snapshot_date=null where puzzle_date='"+date(2)+"'", 'permission denied');
denied("update public.daily_editorial_puzzles set selections=jsonb_set(selections,'{0,canonicalPlayerId}','\"changed\"'),revision=revision+1 where puzzle_date='"+date(2)+"'", 'Sealed original primary cannot be changed');
denied("delete from public.daily_editorial_puzzles where puzzle_date='"+date(2)+"'", 'Sealed original primary cannot be deleted');
denied('truncate public.daily_editorial_puzzles', 'permission denied');
denied("update public.daily_editorial_puzzles set puzzle_date='2098-02-02',revision=revision+1 where puzzle_date='"+date(2)+"'", 'Sealed original primary cannot be changed');
q("set role service_role; update public.daily_editorial_puzzles set status='published',published_at=now(),published_by='qa',revision=revision+1 where puzzle_date='"+date(2)+"'");
q("set role service_role; update public.daily_editorial_puzzles set status='archived',archived_at=now(),archived_by='qa',revision=revision+1 where puzzle_date='"+date(2)+"'");
assert.equal(runSeal(2), 'existing');
assert.equal(inspect(2), '3:'+date(2));
q("begin; set local role service_role; "+seal(3)+" rollback;");
assert.equal(inspect(3), '0:unsealed');
assert.equal(q("select count(*) from public.original_primary_snapshots where puzzle_date='"+date(3)+"'"), '0');

// Real independent sessions. Observe the blocked backend in pg_stat_activity,
// then release the holder. No timing-only assumption about reaching the lock.
let seq=0;
const children = [];
function session(name) {
  const child=spawn('psql',args,{env:{...process.env,PGAPPNAME:name},stdio:['pipe','pipe','pipe']});
  children.push(child);
  const lines=createInterface({input:child.stdout});
  let pending=null, stderr='';
  child.stderr.on('data', c=>{stderr+=c;});
  lines.on('line', line=>{
    if(!pending)return;
    if(line===pending.marker){const p=pending;pending=null;p.resolve(p.rows.join('\n'));}
    else pending.rows.push(line);
  });
  child.on('error', error=>{if(pending){pending.reject(error);pending=null;}});
  child.on('exit', code=>{if(pending){pending.reject(new Error('psql exited '+code+': '+stderr));pending=null;}});
  return {
    run(sql) {
      assert.equal(pending,null);
      return new Promise((resolve,reject)=>{
        const marker='SEAL_PROOF_END_'+(++seq);
        pending={marker,resolve,reject,rows:[]};
        child.stdin.write(sql+'\n\\echo '+marker+'\n');
      });
    },
    close(){child.stdin.end('\\q\n');}
  };
}
async function waitBlocked(name) {
  for(let i=0;i<100;i++){
    if(q("select count(*) from pg_stat_activity where application_name='"+name+"' and wait_event_type='Lock'")==='1')return;
    await delay(50);
  }
  throw Error('Expected independently observed row lock: '+name);
}
try {
  const a=session('seal-proof-holder'), b=session('seal-proof-waiter');
  assert.equal(await a.run("begin; set local role service_role; "+seal(4)), 'created');
  const losingEdit=b.run('set role service_role; '+edit(4));
  await waitBlocked('seal-proof-waiter');
  await a.run('commit;');
  assert.equal(await losingEdit,'');
  assert.equal(inspect(4),'1:'+date(4));

  assert.equal(await a.run('begin; set local role service_role; '+edit(5)), '1');
  const losingSeal=b.run(seal(5));
  await waitBlocked('seal-proof-waiter');
  await a.run('commit;');
  assert.equal(await losingSeal,'conflict');
  assert.equal(inspect(5),'1:unsealed');
  assert.equal(q("select count(*) from public.original_primary_snapshots where puzzle_date='"+date(5)+"'"),'0');

  // A stale repeatable-read writer cannot miss a seal in another transaction.
  assert.equal(await a.run("begin isolation level repeatable read; set local role service_role; select revision from public.daily_editorial_puzzles where puzzle_date='"+date(6)+"';"), '0');
  assert.equal(await b.run(seal(6)),'created');
  const stale = "do $$ begin "+edit(6).replace(' returning revision;',';')+
    " raise exception 'Unexpected stale write'; exception when serialization_failure then null; end $$;";
  await a.run(stale);
  await a.run("do $$ begin truncate public.daily_editorial_puzzles; raise exception 'Unexpected truncate'; exception when insufficient_privilege then null; end $$;");
  await a.run('rollback;');
  assert.equal(inspect(6),'1:'+date(6));

  // Concurrent identical RPCs return the one winner, not another receipt.
  assert.equal(await a.run('begin; set local role service_role; '+seal(7)),'created');
  const retry=b.run(seal(7));
  await waitBlocked('seal-proof-waiter');
  await a.run('commit;');
  assert.equal(await retry,'existing');
  assert.equal(q("select count(*) from public.original_primary_snapshots where puzzle_date='"+date(7)+"'"),'1');
  a.close();b.close();
} finally {
  for(const child of children)if(child.exitCode===null)child.kill();
}
assert.ok(process.env.IB_SEAL_POSTGREST_BIN, 'Require pinned disposable PostgREST binary');
const readerMigration = readdirSync(new URL('migrations/',root)).find(f => f.endsWith('_synchronize_original_primary_reader.sql'));
assert.ok(readerMigration);
execFileSync('psql',[...args,'--single-transaction','-f',new URL('migrations/'+readerMigration,root).pathname]);
try {
  await testOriginalPrimaryReader({q,session,waitBlocked});
  await testPostgrest(q,process.env.IB_SEAL_POSTGREST_BIN, ctx => testOriginalPrimaryReaderHttp({q,session,...ctx}));
  execFileSync('psql',[...args,'--single-transaction','-f',new URL('migrations/20261206203000_automatic_original_primary_release.sql',root).pathname]);
  await testAutomaticPrimaryRelease({q,session,waitBlocked});
  execFileSync('psql',[...args,'--single-transaction','-f',new URL('migrations/20261209025215_prepare_original_primary.sql',root).pathname]);
  file(new URL('migrations/20261211070000_primary_daily_batch_revision.sql', root));
  await testPreparedPrimary({q,session});
  file(new URL('migrations/20261211170000_named_daily_production_chatops.sql',root));
  file(new URL('tests/named_daily_production_chatops.sql',root));
  file(new URL('migrations/20261214090000_stage_official_daily_competition_mode.sql',root));
  file(new URL('migrations/20261217051035_featured_lineup_selection.sql',root));
  file(new URL('tests/featured_lineup_selection.sql',root));
  assert.equal(q("set role service_role; select singleton,targets from public.featured_lineup_selection"), '');
  for (const operation of [
    'select revision from public.featured_lineup_selection',
    'select updated_by from public.featured_lineup_selection',
    'update public.featured_lineup_selection set targets=\'[]\'',
    'delete from public.featured_lineup_selection',
    'select private.read_featured_lineup_selection()',
    "select private.replace_featured_lineup_selection(0,'[]','{}')",
  ]) denied(operation,'permission denied');
  for (const role of ['anon','authenticated']) {
    assert.throws(()=>q('set role '+role+'; select targets from public.featured_lineup_selection'),
      e=>e.stderr?.toString().includes('permission denied'));
    assert.throws(()=>q('set role '+role+'; select private.read_featured_lineup_selection()'),
      e=>e.stderr?.toString().includes('permission denied'));
  }
  const policy = JSON.stringify({namedVisible:true,rankedVisible:true,originalVisible:true,requiredFrom:null,preparedFrom:null});
  const featureDate = q("select ((clock_timestamp() at time zone 'America/Los_Angeles')::date-30)::text");
  const featureIds = ['daily-ed-v1-12345678-1234-4234-8234-123456789011','daily-ed-v1-12345678-1234-4234-8234-123456789012'];
  for (const [i, puzzleId] of featureIds.entries()) {
    q("insert into public.official_daily_publications(puzzle_id,puzzle_date,puzzle_number,edition_key,edition_number,title,schema_version,ruleset_version,clue_snapshot,competition_mode) values ('"+puzzleId+"','"+featureDate+"',92000,'feature-race-"+i+"',"+(i+2)+",'Synthetic race',1,'points-v4','"+clues+"','legacy-practice')");
  }
  const featureRefs = featureIds.map(puzzleId => ({kind:'named',puzzleId,puzzleDate:featureDate}));
  const replace = (revision,targets) => "select private.replace_featured_lineup_selection("+revision+",'"+JSON.stringify(targets)+"'::jsonb,'"+policy+"'::jsonb);";
  const featuredInit = replace(0,[]);
  const first = session('featured-first-editor'), second = session('featured-stale-editor');
  try {
    const proposal = JSON.parse(q("select private.preview_featured_lineup_default('"+policy+"'::jsonb)"));
    assert.deepEqual(proposal.targets,[featureRefs[1]]);
    const winner = JSON.parse(await first.run('begin; '+featuredInit));
    assert.equal(winner.status,'updated');
    assert.equal(winner.selection.revision,1);
    // Manual intentional empty wins against a stale different default proposal.
    const loser = second.run(replace(0,proposal.targets));
    await waitBlocked('featured-stale-editor');
    await first.run('commit;');
    const conflict = JSON.parse(await loser);
    assert.equal(conflict.status,'conflict');
    assert.deepEqual(conflict.selection,winner.selection);
    assert.deepEqual(JSON.parse(q('select private.read_featured_lineup_selection()')),winner.selection);

    // Different concurrent replacements at an existing revision cannot overwrite.
    const changed = JSON.parse(await first.run('begin; '+replace(1,featureRefs)));
    assert.equal(changed.selection.revision,2);
    const stale = second.run(replace(1,[featureRefs[1]]));
    await waitBlocked('featured-stale-editor');
    await first.run('commit;');
    assert.deepEqual(JSON.parse(await stale),{status:'conflict',selection:changed.selection});
    assert.deepEqual(JSON.parse(q(replace(1,featureRefs))),{status:'conflict',selection:changed.selection});
    assert.deepEqual(JSON.parse(q(replace(2,featureRefs))),{status:'existing',selection:changed.selection});
    assert.deepEqual(JSON.parse(q('select private.read_featured_lineup_selection()')),changed.selection);

    // A rolled-back contender must not consume a revision or alter the audit.
    await first.run('begin; '+replace(2,[...featureRefs].reverse()));
    const afterRollback = second.run(replace(2,[featureRefs[0]]));
    await waitBlocked('featured-stale-editor');
    await first.run('rollback;');
    const final = JSON.parse(await afterRollback);
    assert.equal(final.status,'updated'); assert.equal(final.selection.revision,3);
    assert.deepEqual(final.selection.targets,[featureRefs[0]]);
    assert.deepEqual(JSON.parse(q('select private.read_featured_lineup_selection()')),final.selection);
  } finally { first.close(); second.close(); }
  console.log('Featured selection proof PASS: actual migration, whole-list validation, ordered CAS, one-time default, marked/prepared identity, grants and concurrent initialization.');

} finally { for(const child of children)if(child.exitCode===null)child.kill(); }
console.log('Original primary seal proof PASS: permissions, legacy compatibility, immutability, rollback, two race orders, stale RR and identical retry.');
