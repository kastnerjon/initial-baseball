-- Run only against isolated QA in an explicit rollback transaction.
do $test$
declare a uuid; b uuid; id uuid := '10000000-0000-4000-8000-000000008401';
declare id2 uuid := '10000000-0000-4000-8000-000000008402';
declare p jsonb; q jsonb; c jsonb; snap public.custom_nine_issued_challenges%rowtype; res jsonb;
begin
  select u.id into a from auth.users u order by u.id limit 1;
  select u.id into b from auth.users u where u.id<>a order by u.id limit 1;
  if a is null or b is null then raise exception 'Two isolated QA identities required'; end if;
  select * into snap from public.custom_nine_issued_challenges
    where schema_version=2 and jsonb_array_length(canonical_player_ids)=3 and strike_limit=3
    order by issued_at limit 1;
  if not found then raise exception 'Existing isolated 3-slot snapshot required'; end if;
  select jsonb_build_object('title','Draft test','strikeLimit',3,'slots',
    jsonb_agg(jsonb_build_object('playerId',v,'displayName','Fixture player','label','Fixture player') order by ord))
    into p from jsonb_array_elements_text(snap.canonical_player_ids) with ordinality t(v,ord);
  q:=jsonb_set(p,'{title}','"Draft revised"');
  res:=public.save_account_custom_lineup_draft(a,id,0,p);
  if res->>'kind' IS DISTINCT FROM 'saved' or (res->>'revision')::int IS DISTINCT FROM 1 then raise exception 'create'; end if;
  res:=public.save_account_custom_lineup_draft(a,id,0,p);
  if (res->>'revision')::int IS DISTINCT FROM 1 then raise exception 'create retry'; end if;
  if public.save_account_custom_lineup_draft(b,id,0,p)->>'kind' IS DISTINCT FROM 'not_found' then raise exception 'owner isolation'; end if;
  res:=public.save_account_custom_lineup_draft(a,id,1,q);
  if (res->>'revision')::int IS DISTINCT FROM 2 then raise exception 'CAS save'; end if;
  if public.save_account_custom_lineup_draft(a,id,1,p)->>'kind' IS DISTINCT FROM 'conflict' then raise exception 'stale overwrite'; end if;
  if (public.save_account_custom_lineup_draft(a,id,1,q)->>'revision')::int IS DISTINCT FROM 2 then raise exception 'save retry'; end if;
  c:=to_jsonb(snap)||jsonb_build_object('puzzle_id','custom-lineup-v2-'||id::text,'creator_account_id',a,'display_title','Draft revised','owner_capability_digest',null,'issued_at',now());
  if public.issue_account_custom_lineup_draft(b,id,2,q,c)->>'kind' IS DISTINCT FROM 'not_found' then raise exception 'issue owner isolation'; end if;
  if public.issue_account_custom_lineup_draft(a,id,1,p,c)->>'kind' IS DISTINCT FROM 'conflict' then raise exception 'stale issue'; end if;
  begin
    perform public.issue_account_custom_lineup_draft(a,id,2,q,jsonb_set(c,'{canonical_player_ids}','[]'));
    raise exception 'invalid issue accepted';
  exception when check_violation then null;
  end;
  if not exists(select 1 from public.account_custom_lineup_drafts where draft_id=id and payload=q and revision=2 and issued_puzzle_id is null) then raise exception 'failed issue consumed draft'; end if;
  res:=public.issue_account_custom_lineup_draft(a,id,2,q,c);
  if res->>'kind' IS DISTINCT FROM 'issued' or res->>'puzzleId' IS DISTINCT FROM 'custom-lineup-v2-'||id::text or (res->>'revision')::int IS DISTINCT FROM 2 then raise exception 'issue'; end if;
  if public.issue_account_custom_lineup_draft(a,id,1,p,c)->>'kind' IS DISTINCT FROM 'conflict' then raise exception 'stale revision receipt'; end if;
  if public.issue_account_custom_lineup_draft(a,id,2,q,c) is distinct from res then raise exception 'issue retry'; end if;
  if public.save_account_custom_lineup_draft(a,id,2,q) is distinct from res then raise exception 'post-issue save'; end if;
  if not exists(select 1 from public.account_custom_lineup_drafts where draft_id=id and payload is null and issued_puzzle_id=res->>'puzzleId') then raise exception 'receipt'; end if;
  if (select count(*) from public.custom_nine_issued_challenges where puzzle_id=res->>'puzzleId' and creator_account_id=a)<>1 then raise exception 'duplicate or invalid ownership'; end if;
  if public.save_account_custom_lineup_draft(a,id2,0,p)->>'kind' IS DISTINCT FROM 'saved' then raise exception 'second draft'; end if;
  if public.discard_account_custom_lineup_draft(b,id2,1)->>'kind' IS DISTINCT FROM 'not_found' then raise exception 'discard wrong owner'; end if;
  if public.discard_account_custom_lineup_draft(a,id2,2)->>'kind' IS DISTINCT FROM 'conflict' then raise exception 'discard stale revision'; end if;
  if public.discard_account_custom_lineup_draft(a,id2,1)->>'kind' IS DISTINCT FROM 'discarded' then raise exception 'discard'; end if;
  if public.discard_account_custom_lineup_draft(a,id2,1)->>'kind' IS DISTINCT FROM 'discarded' then raise exception 'discard retry'; end if;
  if public.save_account_custom_lineup_draft(a,id2,0,p)->>'kind' IS DISTINCT FROM 'not_found' then raise exception 'discard resurrection'; end if;
  if public.issue_account_custom_lineup_draft(a,id2,1,p,c)->>'kind' IS DISTINCT FROM 'not_found' then raise exception 'discard issue'; end if;
  if public.discard_account_custom_lineup_draft(a,id,2)->>'kind' IS DISTINCT FROM 'conflict' then raise exception 'discard issued'; end if;
  if not exists(select 1 from public.account_custom_lineup_drafts where draft_id=id2 and discarded_at is not null and payload is null) then raise exception 'discard retained payload'; end if;
  if has_function_privilege('authenticated','public.discard_account_custom_lineup_draft(uuid,uuid,integer)','execute') then raise exception 'discard public grant'; end if;
  if has_table_privilege('anon','public.account_custom_lineup_drafts','select') or has_table_privilege('authenticated','public.account_custom_lineup_drafts','select')
    or has_function_privilege('anon','public.save_account_custom_lineup_draft(uuid,uuid,integer,jsonb)','execute')
    or has_function_privilege('authenticated','public.issue_account_custom_lineup_draft(uuid,uuid,integer,jsonb,jsonb)','execute') then raise exception 'public grant'; end if;
  if not exists(select 1 from pg_class where oid='public.account_custom_lineup_drafts'::regclass and relrowsecurity) then raise exception 'RLS'; end if;
end;
$test$;
