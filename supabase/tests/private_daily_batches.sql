-- Rollback-only lifecycle fixtures; synthetic draft revision, no network request.
begin;
do $$
declare
  b uuid; t uuid; c jsonb; r jsonb; i integer; rejected boolean := false;
begin
  b := private.prepare_daily_batch((select jsonb_agg(jsonb_build_object(
    'puzzleDate','2099-01-01','editionKey','test-'||n,'editionNumber',n+1))
    from generate_series(1,15) n));
  assert jsonb_array_length(private.daily_batch_report(b)->'items')=15;
  assert private.daily_batch_report(b)->>'reviewDigest' is null;
  for i in 1..15 loop
    t := gen_random_uuid();
    update private.daily_batch_items set ticket_hash=sha256(uuid_send(t)),expires=now()-interval '1 second'
      where batch=b and position=i;
    assert public.claim_daily_batch_item(t) is null;
    update private.daily_batch_items set expires=clock_timestamp()+interval '1 minute' where batch=b and position=i;
    c := public.claim_daily_batch_item(t);
    assert c->>'lease' is not null and c->>'reviewed' is null;
    assert public.claim_daily_batch_item(t) is null;
    assert not public.finish_daily_batch_item((c->>'lease')::uuid,null,'unexpected',false);
    assert public.finish_daily_batch_item((c->>'lease')::uuid,jsonb_build_object('occurrenceId',gen_random_uuid()),null,false);
    assert not public.finish_daily_batch_item((c->>'lease')::uuid,null,null,true);
  end loop;
  r := private.daily_batch_report(b);
  begin
    perform private.approve_daily_schedule_and_issue(b,'wrong');
  exception when raise_exception then rejected := true;
  end;
  assert rejected;
  perform private.approve_daily_schedule_and_issue(b,r->>'reviewDigest');
  for i in 1..15 loop
    t := gen_random_uuid();
    update private.daily_batch_items set ticket_hash=sha256(uuid_send(t)),expires=clock_timestamp()+interval '1 minute'
      where batch=b and position=i;
    c := public.claim_daily_batch_item(t);
    assert not public.finish_daily_batch_item((c->>'lease')::uuid,null,'wrong',false);
    assert public.finish_daily_batch_item((c->>'lease')::uuid,null,'daily-ed-v1-'||(c->'reviewed'->>'occurrenceId'),false);
  end loop;
  assert (select count(*)=15 from private.daily_batch_items where batch=b and puzzle_id is not null);
end $$;
-- A stale approval can be replaced only after a real draft revision advances.
-- The earlier approval, completed sibling, and original batch identity survive.
do $$
declare
  b uuid; d uuid := gen_random_uuid(); k text := 'batch-fixture-'||replace(d::text,'-','');
  t uuid; c jsonb; old_digest text; new_digest text; old_lease uuid;
  request jsonb; revised jsonb; sibling_id text; rejected boolean;
begin
  request := jsonb_build_object('puzzleDate','2099-12-31','editionKey',k,
    'editionNumber',987654,'title','Original fixture');
  revised := request||jsonb_build_object('title','Revised fixture');
  insert into public.official_daily_editorial_drafts(occurrence_id,puzzle_date,puzzle_number,
    edition_key,edition_number,title,selections,created_by,updated_by)
    values(d,'2099-12-31',1,k,987654,'Original fixture',
      (select jsonb_agg(jsonb_build_object('slot',n,'canonicalPlayerId','fixture-'||n,'source','manual')
        order by n) from generate_series(1,9) n),'chatops:assistant','chatops:assistant');
  b := private.prepare_daily_batch(jsonb_build_array(request,
    jsonb_build_object('puzzleDate','2099-12-31','editionKey',k||'-sibling','editionNumber',987655)));
  sibling_id := 'daily-ed-v1-'||gen_random_uuid();
  update private.daily_batch_items set reviewed=jsonb_build_object('occurrenceId',d,'revision',0)
    where batch=b and position=1;
  update private.daily_batch_items set reviewed=jsonb_build_object('occurrenceId',
    substring(sibling_id from 13),'revision',0) where batch=b and position=2;
  old_digest := private.daily_batch_report(b)->>'reviewDigest';
  perform private.approve_daily_schedule_and_issue(b,old_digest);
  update private.daily_batch_items set puzzle_id=sibling_id where batch=b and position=2;
  t := gen_random_uuid();
  update private.daily_batch_items set ticket_hash=sha256(uuid_send(t)),
    expires=clock_timestamp()+interval '1 minute' where batch=b and position=1;
  c := public.claim_daily_batch_item(t);
  old_lease := (c->>'lease')::uuid;
  rejected := false;
  begin perform private.re_review_daily_batch_item(b,1,revised);
  exception when raise_exception then rejected := true; end;
  assert rejected;
  update public.official_daily_editorial_drafts set title='Revised fixture',revision=1
    where occurrence_id=d;
  perform private.re_review_daily_batch_item(b,1,revised);
  assert not public.finish_daily_batch_item(old_lease,null,'daily-ed-v1-'||d,false);
  assert public.claim_daily_batch_item(t) is null;
  assert private.daily_batch_report(b)->>'reviewDigest' is null;
  assert (select prior_reviews->0->>'approvalDigest'=old_digest and approved_at is null
    and reviewed is null and lease is null and ticket_hash is null
    from private.daily_batch_items where batch=b and position=1);
  assert (select puzzle_id=sibling_id and approval_digest=old_digest
    from private.daily_batch_items where batch=b and position=2);
  t := gen_random_uuid();
  update private.daily_batch_items set ticket_hash=sha256(uuid_send(t)),
    expires=clock_timestamp()+interval '1 minute' where batch=b and position=1;
  c := public.claim_daily_batch_item(t);
  assert public.finish_daily_batch_item((c->>'lease')::uuid,
    jsonb_build_object('occurrenceId',d,'revision',1),null,false);
  rejected := false;
  begin perform private.approve_daily_schedule_and_issue(b,old_digest);
  exception when raise_exception then rejected := true; end;
  assert rejected;
  new_digest := private.daily_batch_report(b)->>'reviewDigest';
  assert new_digest<>old_digest;
  perform private.approve_daily_schedule_and_issue(b,new_digest);
  assert (select approval_digest=new_digest from private.daily_batch_items where batch=b and position=1);
  assert (select approval_digest=old_digest and puzzle_id=sibling_id
    from private.daily_batch_items where batch=b and position=2);
  rejected := false;
  begin perform private.re_review_daily_batch_item(b,2,revised);
  exception when raise_exception then rejected := true; end;
  assert rejected;
  assert not has_function_privilege('anon','private.re_review_daily_batch_item(uuid,integer,jsonb)','execute');
  assert not has_function_privilege('authenticated','private.re_review_daily_batch_item(uuid,integer,jsonb)','execute');
  assert not has_function_privilege('service_role','private.re_review_daily_batch_item(uuid,integer,jsonb)','execute');
end $$;
rollback;
