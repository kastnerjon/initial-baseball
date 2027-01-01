-- Run only in a disposable database or under rollback in isolated QA.
begin;
set local lock_timeout='500ms';
set local statement_timeout='15s';
do $setup$
declare
  creator uuid:=gen_random_uuid(); player uuid:=gen_random_uuid();
  t regclass:='public.custom_lineup_retirements'::regclass;
  v regclass:='public.custom_lineup_creations_v1'::regclass;
  prefix text:='custom-lineup-v2-'; id text;
  clues jsonb := '{"schemaVersion":1,"hintLayout":[{"slot":1,"hintType":"main_decade","displayLabel":"Decade"},{"slot":2,"hintType":"teams","displayLabel":"Teams"},{"slot":3,"hintType":"position","displayLabel":"Position"},{"slot":4,"hintType":"stats","displayLabel":"Stats"}],"pitches":[{"pitchNumber":1,"canonicalPlayerId":"fixture-player-1","initials":"P1","hintValues":["2000s","Mets","SS","HR 123"]}]}';
begin
  if not (select relrowsecurity from pg_class where oid=t)
    or has_any_column_privilege('anon',t,'select,insert,update,references')
    or has_any_column_privilege('authenticated',t,'select,insert,update,references')
    or has_table_privilege('anon',v,'select') or has_table_privilege('authenticated',v,'select')
    or (select 'security_invoker=true'=any(reloptions) from pg_class where oid=v) is not true
    or has_table_privilege('service_role',t,'delete,truncate')
    or has_any_column_privilege('service_role',t,'update')
    or has_column_privilege('service_role',t,'owner_id','select')
    or has_column_privilege('service_role',t,'retired_at','insert')
    or has_any_column_privilege('service_role','public.custom_nine_issued_challenges','update')
    or has_table_privilege('service_role','public.custom_nine_issued_challenges','delete')
    then raise exception 'Retirement privileges'; end if;
  insert into auth.users(id) values(creator),(player);
  insert into public.account_profiles(account_id,display_alias) values(creator,'Retirement QA');
  perform set_config('ib.qa.creator',creator::text,true);
  perform set_config('ib.qa.player',player::text,true);
  for i in 1..43 loop
    id:=prefix||gen_random_uuid()::text;
    insert into public.custom_nine_issued_challenges(puzzle_id,schema_version,ruleset_version,
      canonical_player_ids,clue_snapshot,issued_at,creator_account_id,display_title)
    values(id,2,'points-v4','["fixture-player-1"]',clues,now()-i*interval '1 minute',
      case when i<>43 then creator end,'Fixture '||i);
    perform set_config('ib.qa.item'||i,id,true);
  end loop;
  id:=current_setting('ib.qa.item1');
  insert into public.account_custom_lineup_drafts(draft_id,account_id,revision,issued_puzzle_id)
    values(right(id,36)::uuid,creator,1,id);
end;
$setup$;

set local role service_role;
do $checks$
declare
  creator uuid:=current_setting('ib.qa.creator'); player uuid:=current_setting('ib.qa.player');
  id text:=current_setting('ib.qa.item1'); hidden text:=current_setting('ib.qa.item2');
  pending text:=current_setting('ib.qa.item3'); unlisted text:=current_setting('ib.qa.item4');
  legacy text:=current_setting('ib.qa.item43'); other text;
  historical jsonb; before_pick jsonb; played record; guest uuid:=gen_random_uuid();
  account_digest text:=repeat('a',64); guest_digest text:=repeat('b',64);
  facts jsonb := '[{"pitchNumber":1,"initials":"P1","outcome":"HR","hintsRevealed":0,"wrongGuesses":0,"resolution":"correct"}]';
  summary jsonb := '{"points":4,"maximumPoints":4,"atBatsCompleted":1,"totalAtBats":1,"completed":true,"strikeouts":0}';
begin
  if public.custom_creator_report_v1(id,creator)->>'title' is distinct from 'Fixture 1'
    or public.custom_creator_report_v1(id,player) is not null
    or public.community_owner_v2(id,creator,'submit',0,'Fixture 1','Retirement QA')->>'state' is distinct from 'public'
    then raise exception 'Live fixture unavailable'; end if;
  foreach other in array array[id,legacy,'custom-lineup-v2-'||gen_random_uuid(),null] loop
    begin
      insert into public.custom_lineup_retirements(puzzle_id,owner_id)
        values(other,case when other=id then player else creator end) on conflict (puzzle_id) do nothing;
      raise exception 'Invalid owner or challenge accepted';
    exception when sqlstate 'PT404' then null; end;
  end loop;
  if public.report_community_v1(id,player,'spam') is distinct from 'ok'
    then raise exception 'Report fixture failed'; end if;
  before_pick:=public.select_custom_lineup_account_attempt(player,id,'initial',account_digest);
  if before_pick->>'status' is distinct from 'ready' then raise exception 'Existing player'; end if;
  insert into public.custom_nine_attempt_states(challenge_id,attempt_id,browser_key_digest,revision,
    current_progression_token,terminal_at_bats,status) values(id,guest,guest_digest,0,'guest','[]','active');

  -- Losing the transaction must leave every entry point unchanged.
  begin
    insert into public.custom_lineup_retirements(puzzle_id,owner_id) values(id,creator);
    raise exception 'Simulate rollback' using errcode='P0002';
  exception when no_data_found then null; end;
  if not exists(select from public.community_current where puzzle_id=id and revision=1)
    or not exists(select from public.custom_lineup_creations_v1 where puzzle_id=id)
    then raise exception 'Partial retirement'; end if;

  for i in 1..2 loop
    insert into public.custom_lineup_retirements(puzzle_id,owner_id)
      values(id,creator) on conflict(puzzle_id) do nothing;
    if found<>(i=1) then raise exception 'Lost acknowledgement retry'; end if;
  end loop;
  begin
    insert into public.custom_lineup_retirements(puzzle_id,owner_id)
      values(id,player) on conflict (puzzle_id) do nothing;
    raise exception 'Wrong owner retry';
  exception when sqlstate 'PT404' then null; end;
  if not exists(select from public.community_lineups where puzzle_id=id and state='unlisted' and revision=2)
    or not exists(select from public.community_events where puzzle_id=id and revision=2 and action='unlist')
    or not exists(select from public.community_reports where puzzle_id=id and revision=1)
    or exists(select from public.community_current where puzzle_id=id)
    or public.custom_creator_report_v1(id,creator) is not null
    or public.community_directory_v1()::text like '%'||id||'%'
    or public.community_browse_v1((select creator_key from public.account_profiles where account_id=creator))::text like '%'||id||'%'
    or public.report_community_v1(id,player,'spam') is distinct from 'missing'
    or public.issue_account_custom_lineup_draft(creator,right(id,36)::uuid,1,null,null)->>'puzzleId' is distinct from id
    then raise exception 'Directory, report, moderation or receipt drift'; end if;
  if (select array_agg(puzzle_id order by issued_at desc) from
       (select puzzle_id,issued_at from public.custom_lineup_creations_v1 where creator_account_id=creator
        order by issued_at desc limit 40) page)[40] is distinct from current_setting('ib.qa.item41')
    then raise exception 'Filter must precede paging'; end if;
  begin
    perform public.community_owner_v2(id,creator,'submit',2,'Fixture 1','Retirement QA');
    raise exception 'Republished';
  exception when sqlstate 'PT410' then null; end;
  begin
    insert into public.custom_nine_attempt_states(challenge_id,attempt_id,browser_key_digest,revision,
      current_progression_token,terminal_at_bats,status) values(id,gen_random_uuid(),repeat('d',64),0,'new','[]','active');
    raise exception 'New guest started';
  exception when sqlstate 'PT410' then null; end;
  if public.select_custom_lineup_account_attempt(player,id,'retry',repeat('e',64)) is distinct from before_pick
    then raise exception 'Previous account reservation lost'; end if;
  -- Complete a guest and a verified account from their original reservations.
  foreach other in array array[guest_digest,account_digest] loop
    update public.custom_nine_attempt_states set revision=1,current_progression_token='end',terminal_at_bats=facts,
      status='completed',completed_at=now(),result_account_verified_revision=case when result_account_bound then 1 end
      where challenge_id=id and browser_key_digest=other and revision=0;
    if not found then raise exception 'Progress lost'; end if;
    select * into strict played from public.admit_custom_lineup_v2_completed_attempt(id,other,summary,array[4::numeric]);
    if not played.created then raise exception 'Completion blocked'; end if;
    select * into strict played from public.admit_custom_lineup_v2_completed_attempt(id,other,summary,array[4::numeric]);
    if played.created then raise exception 'Completion duplicated'; end if;
  end loop;
  if not exists(select from public.custom_result_account_links where account_id=player and submission_id=before_pick->>'attempt_id')
    or (select count(*) from public.custom_lineup_v2_eligible_scores_v1(id))<>2
    then raise exception 'Player history or scores lost'; end if;

  -- Unlike the unfinished games above, this one has a scorecard BEFORE retirement.
  perform public.select_custom_lineup_account_attempt(player,hidden,'initial',account_digest);
  update public.custom_nine_attempt_states set revision=1,current_progression_token='finished',
      terminal_at_bats=facts,status='completed',completed_at=now(),result_account_verified_revision=1
    where challenge_id=hidden and browser_key_digest=account_digest;
  perform public.admit_custom_lineup_v2_completed_attempt(hidden,account_digest,summary,array[4::numeric]);
  select to_jsonb(r) into strict historical from public.read_account_game_results_v1(player,p_lineup_id=>hidden) r;
  insert into public.community_lineups(puzzle_id,owner_id,title,byline,state,revision)
    values(hidden,creator,'Fixture 2','Retirement QA','hidden',1),
          (pending,creator,'Fixture 3','Retirement QA','pending',1);
  insert into public.custom_lineup_retirements(puzzle_id,owner_id) values(hidden,creator),(pending,creator),(unlisted,creator);
  if historical->>'lineup_id' is distinct from hidden or historical is distinct from
    (select to_jsonb(r) from public.read_account_game_results_v1(player,p_lineup_id=>hidden) r)
    then raise exception 'Scorecard or statistics changed'; end if;
  if not exists(select from public.community_lineups where puzzle_id=hidden and state='hidden' and revision=1)
    or not exists(select from public.community_lineups where puzzle_id=pending and state='unlisted' and revision=2)
    or exists(select from public.community_lineups where puzzle_id=unlisted)
    then raise exception 'Listing state mismatch'; end if;
  begin
    perform public.select_custom_lineup_account_attempt(player,unlisted,'initial',repeat('f',64));
    raise exception 'New account started';
  exception when sqlstate 'PT410' then null; end;
  begin
    perform public.community_owner_v1(unlisted,creator,'submit',0,'Fixture 4','Retirement QA');
    raise exception 'Legacy publication accepted';
  exception when sqlstate 'PT410' then null; end;
end;
$checks$;

reset role;
do $account_removal$
declare id text:=current_setting('ib.qa.item1');
begin
  delete from auth.users u where u.id=current_setting('ib.qa.creator')::uuid;
  if not exists(select from public.custom_lineup_retirements where puzzle_id=id and owner_id is null)
    or (select count(*) from public.custom_nine_completed_results where challenge_id=id)<>2
    then raise exception 'Creator deletion reopened link or erased results'; end if;
end;
$account_removal$;
rollback;
