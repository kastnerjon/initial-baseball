-- Run only in the disposable PostgreSQL proof. All fixtures roll back.
begin;
do $test$
declare
  today date := (clock_timestamp() at time zone 'America/Los_Angeles')::date;
  past date := today-20; other date := today-21; prepared_date date := today-19;
  policy jsonb := '{"namedVisible":true,"rankedVisible":true,"originalVisible":true,"requiredFrom":null,"preparedFrom":null}';
  n1 text := 'daily-ed-v1-12345678-1234-4234-8234-123456789001';
  n2 text := 'daily-ed-v1-12345678-1234-4234-8234-123456789002';
  future_id text := 'daily-ed-v1-12345678-1234-4234-8234-123456789003';
  reserved_id text := 'daily-ed-v1-12345678-1234-4234-8234-123456789004';
  unknown_id text := 'daily-ed-v1-12345678-1234-4234-8234-123456789005';
  primary_id text; missing_id text; ref1 jsonb; ref2 jsonb; primary_ref jsonb;
  bad jsonb; proposal jsonb; before_state jsonb; result jsonb;
  roster jsonb; pitches jsonb; clues jsonb; invalid_policy jsonb; prepared_policy jsonb;
  prepared_id text; prepared_ref jsonb;
  denied boolean; i integer;
begin
  assert private.read_featured_lineup_selection() is null;
  assert not exists(select 1 from public.official_daily_publications where puzzle_date<=today);
  result := private.preview_featured_lineup_default(policy);
  assert result->>'status'='candidate' and result->'targets'='[]'::jsonb;
  assert private.read_featured_lineup_selection() is null;
  result := private.replace_featured_lineup_selection(0,result->'targets',policy);
  assert result->>'status'='updated' and result->'selection'->>'revision'='1';
  assert result->'selection'->'targets'='[]'::jsonb;
  assert result->'selection'->>'updatedBy'=current_user;
  select jsonb_agg(jsonb_build_object('slot',n,'canonicalPlayerId','fixture-'||n,'source','manual') order by n),
    jsonb_agg(jsonb_build_object('pitchNumber',n,'canonicalPlayerId','fixture-'||n) order by n)
    into roster,pitches from generate_series(1,9) n;
  clues := jsonb_build_object('schemaVersion',1,'hintLayout',jsonb_build_array(1,2,3,4),'pitches',pitches);
  insert into public.official_daily_publications(puzzle_id,puzzle_date,puzzle_number,edition_key,edition_number,title,schema_version,ruleset_version,clue_snapshot,competition_mode)
    values (n1,past,91001,'fixture-practice',2,'Synthetic practice',1,'points-v4',clues,'legacy-practice'),
      (n2,today,91002,'fixture-ranked',3,'Synthetic ranked',1,'points-v4',clues,'ranked'),
      (future_id,today+1,91003,'fixture-future',2,'Synthetic future',1,'points-v4',clues,'ranked'),
      (reserved_id,today,91002,'fixture-reserved',1,'Synthetic reserved',1,'points-v4',clues,'ranked');
  ref1 := jsonb_build_object('kind','named','puzzleId',n1,'puzzleDate',past);
  ref2 := jsonb_build_object('kind','named','puzzleId',n2,'puzzleDate',today);
  -- Publishing another edition does not overwrite an intentional empty list.
  assert private.read_featured_lineup_selection()->'targets'='[]'::jsonb;
  assert private.preview_featured_lineup_default(policy)->>'status'='initialized';
  assert private.replace_featured_lineup_selection(0,jsonb_build_array(ref2),policy)->>'status'='conflict';
  result := private.replace_featured_lineup_selection(1,jsonb_build_array(ref1,ref2),policy);
  assert result->>'status'='updated' and result->'selection'->>'revision'='2';
  assert result->'selection'->'targets'=jsonb_build_array(ref1,ref2);
  assert private.replace_featured_lineup_selection(1,jsonb_build_array(ref2),policy)->>'status'='conflict';
  assert private.replace_featured_lineup_selection(2,jsonb_build_array(ref1,ref2),policy)->>'status'='existing';
  before_state := private.read_featured_lineup_selection();
  for bad in select value from jsonb_array_elements(jsonb_build_array(
    ref1||'{"href":"https://external.invalid"}'::jsonb,
    ref1||jsonb_build_object('puzzleDate',today),
    ref2||jsonb_build_object('puzzleId',future_id,'puzzleDate',today+1),
    ref2||jsonb_build_object('puzzleId',reserved_id),
    ref2||jsonb_build_object('puzzleId',unknown_id),
    ref2||'{"kind":"custom"}'::jsonb,
    ref2||'{"puzzleDate":"2026-02-30"}'::jsonb,
    ref2||'{"puzzleId":"https://external.invalid"}'::jsonb,
    ref1
  )) loop
    denied := false;
    begin perform private.replace_featured_lineup_selection(2,jsonb_build_array(ref1,bad),policy);
    exception when data_exception then denied:=true; end;
    assert denied, 'Reject the complete invalid proposal';
    assert private.read_featured_lineup_selection()=before_state;
  end loop;
  denied:=false;
  begin perform private.replace_featured_lineup_selection(2,
    (select jsonb_agg(ref1) from generate_series(1,13)),policy);
  exception when data_exception then denied:=true; end;
  assert denied and private.read_featured_lineup_selection()=before_state;
  invalid_policy := jsonb_set(policy,'{rankedVisible}','false');
  denied:=false;
  begin perform private.replace_featured_lineup_selection(2,jsonb_build_array(ref2),invalid_policy);
  exception when data_exception then denied:=true; end;
  assert denied and private.read_featured_lineup_selection()=before_state;
  result:=private.replace_featured_lineup_selection(2,jsonb_build_array(ref2,ref1),policy);
  assert result->'selection'->>'revision'='3';
  assert result->'selection'->'targets'=jsonb_build_array(ref2,ref1);

  -- Synthetic historical receipts only, seed before exercising the real
  -- coherent SQL reader. Never disable triggers in an application operation.
  update private.original_primary_release_policy set required_from=null,release_mode='release' where singleton;
  primary_id := 'daily-'||past::text||'-editorial-12345678';
  missing_id := 'daily-'||other::text||'-editorial-12345678';
  perform set_config('session_replication_role','replica',true);
  insert into public.daily_editorial_puzzles(id,puzzle_date,puzzle_number,status,revision,selections,
    created_at,created_by,updated_at,updated_by,scheduled_at,scheduled_by,sealed_snapshot_date)
    values ('daily-'||past::text||'-v1',past,91004,'scheduled',1,roster,
      ((past-1)::timestamp at time zone 'America/Los_Angeles'), 'fixture', ((past-1)::timestamp at time zone 'America/Los_Angeles'), 'fixture', ((past-1)::timestamp at time zone 'America/Los_Angeles'),'fixture',past),
      ('daily-'||other::text||'-v1',other,91005,'scheduled',1,roster,
      ((other-1)::timestamp at time zone 'America/Los_Angeles'), 'fixture', ((other-1)::timestamp at time zone 'America/Los_Angeles'), 'fixture', ((other-1)::timestamp at time zone 'America/Los_Angeles'),'fixture',null);
  insert into public.original_primary_snapshots(puzzle_date,puzzle_number,puzzle_id,ruleset_version,editorial_revision,clue_snapshot,issued_at,issuance_mode)
    values(past,91004,primary_id,'points-v4',0,clues,((past-1)::timestamp at time zone 'America/Los_Angeles'),'advance');
  perform set_config('session_replication_role','origin',true);
  primary_ref := jsonb_build_object('kind','original-primary','puzzleDate',past,'puzzleId',primary_id);
  result:=private.replace_featured_lineup_selection(3,jsonb_build_array(primary_ref,ref2),policy);
  assert result->'selection'->>'revision'='4';
  before_state := private.read_featured_lineup_selection();
  for bad in select value from jsonb_array_elements(jsonb_build_array(
    primary_ref||jsonb_build_object('puzzleId','daily-'||past::text||'-editorial-87654321'),
    primary_ref||jsonb_build_object('puzzleDate',other,'puzzleId',missing_id),
    primary_ref||jsonb_build_object('puzzleDate',today,'puzzleId','daily-'||today::text||'-editorial-12345678')
  )) loop
    denied:=false;
    begin perform private.replace_featured_lineup_selection(4,jsonb_build_array(ref2,bad),policy);
    exception when data_exception then denied:=true; end;
    assert denied and private.read_featured_lineup_selection()=before_state;
  end loop;
  -- A prepared original must agree with the deployed cutoff, exact
  -- immutable snapshot identity, revision, clock and stored roster.
  update private.original_primary_release_policy set required_from=prepared_date,release_mode='prepared' where singleton;
  prepared_policy := policy||jsonb_build_object('requiredFrom',prepared_date,'preparedFrom',prepared_date);
  prepared_id := 'daily-'||prepared_date::text||'-editorial-12345678';
  perform set_config('session_replication_role','replica',true);
  insert into public.daily_editorial_puzzles(id,puzzle_date,puzzle_number,status,revision,selections,
    created_at,created_by,updated_at,updated_by,scheduled_at,scheduled_by,prepared_snapshot)
  values ('daily-'||prepared_date::text||'-v1',prepared_date,91006,'scheduled',1,roster,
    ((prepared_date-1)::timestamp at time zone 'America/Los_Angeles'),'fixture',
    ((prepared_date-1)::timestamp at time zone 'America/Los_Angeles'),'fixture',
    ((prepared_date-1)::timestamp at time zone 'America/Los_Angeles'),'fixture',
    jsonb_build_object('schemaVersion',1,'puzzleId',prepared_id,'puzzleDate',prepared_date,
      'puzzleNumber',91006,'editorialRevision',1,'rulesetVersion','points-v4',
      'clueSnapshot',clues,'preparedAt',((prepared_date-1)::timestamp at time zone 'America/Los_Angeles')));
  perform set_config('session_replication_role','origin',true);
  prepared_ref := jsonb_build_object('kind','original-primary','puzzleDate',prepared_date,'puzzleId',prepared_id);
  denied:=false;
  begin perform private.replace_featured_lineup_selection(4,jsonb_build_array(prepared_ref),policy);
  exception when data_exception then denied:=true; end;
  assert denied and private.read_featured_lineup_selection()=before_state;
  result:=private.replace_featured_lineup_selection(4,jsonb_build_array(prepared_ref),prepared_policy);
  assert result->'selection'->>'revision'='5';
  before_state:=private.read_featured_lineup_selection();
  perform set_config('session_replication_role','replica',true);
  update public.daily_editorial_puzzles set prepared_snapshot=jsonb_set(prepared_snapshot,'{editorialRevision}','0')
    where puzzle_date=prepared_date;
  perform set_config('session_replication_role','origin',true);
  denied:=false;
  begin perform private.replace_featured_lineup_selection(5,jsonb_build_array(ref2,prepared_ref),prepared_policy);
  exception when data_exception then denied:=true; end;
  assert denied and private.read_featured_lineup_selection()=before_state;
  result:=private.replace_featured_lineup_selection(5,'[]'::jsonb,prepared_policy);

  assert result->'selection'->>'revision'='6' and result->'selection'->'targets'='[]'::jsonb;
  -- Reset only the disposable fixture to prove deterministic default selection.
  delete from public.featured_lineup_selection;
  result:=private.preview_featured_lineup_default(policy);
  assert result->'targets'=jsonb_build_array(ref2);
  result:=private.replace_featured_lineup_selection(0,result->'targets',policy);
  assert result->'selection'->'targets'=jsonb_build_array(ref2);
  delete from public.featured_lineup_selection;
  result:=private.preview_featured_lineup_default(invalid_policy);
  assert result->'targets'=jsonb_build_array(ref1);
  result:=private.replace_featured_lineup_selection(0,result->'targets',invalid_policy);
  assert result->'selection'->'targets'=jsonb_build_array(ref1);
  delete from public.featured_lineup_selection;
  insert into public.official_daily_publications(puzzle_id,puzzle_date,puzzle_number,edition_key,edition_number,title,schema_version,ruleset_version,clue_snapshot,competition_mode)
    values (unknown_id,today,91002,'fixture-unclassified',4,'Synthetic unclassified',1,'points-v4',clues,null);
  denied:=false;
  begin perform private.preview_featured_lineup_default(policy);
  exception when data_exception then denied:=true; end;
  assert denied and private.read_featured_lineup_selection() is null;
end $test$;
rollback;
