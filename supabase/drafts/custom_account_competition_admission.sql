-- DRAFT ONLY. Preserve all existing admitted results. Apply a first committed
-- account+lineup+ruleset competition decision only to new verified links.
-- Canonical completion facts remain intact for private history.
create table public.custom_account_competition_admissions (
  submission_id text primary key references public.custom_nine_completed_results(submission_id) on delete restrict,
  account_id uuid references auth.users(id) on delete set null,
  challenge_id text not null references public.custom_nine_issued_challenges(puzzle_id) on delete restrict,
  ruleset_version text not null check (ruleset_version='points-v4'),
  admitted boolean not null
);
create unique index custom_account_one_competitive_winner
  on public.custom_account_competition_admissions(account_id,challenge_id,ruleset_version)
  where admitted and account_id is not null;
alter table public.custom_account_competition_admissions enable row level security;
revoke all on public.custom_account_competition_admissions from public,anon,authenticated,service_role;
grant select,insert on public.custom_account_competition_admissions to service_role;

-- Runs within the existing result/link/at-bat admission transaction. A unique
-- index, not a read-then-write assumption, arbitrates simultaneous new winners.
-- Existing linked results are grandfathered: do not change their ranking, but
-- do not award that account an additional competitive entry after installation.
create function public.classify_custom_account_completion()
returns trigger language plpgsql security invoker set search_path='' as $classify$
declare v_challenge text; v_ruleset text;
begin
  select r.challenge_id,r.ruleset_version into strict v_challenge,v_ruleset
    from public.custom_nine_completed_results r
    where r.submission_id=new.submission_id and r.schema_version=2 and r.ruleset_version='points-v4';
  if not exists (
    select 1 from public.custom_result_account_links l
    join public.custom_nine_completed_results r on r.submission_id=l.submission_id
    left join public.custom_account_competition_admissions c on c.submission_id=l.submission_id
    where l.account_id=new.account_id and l.submission_id<>new.submission_id
      and r.challenge_id=v_challenge and r.ruleset_version=v_ruleset
      and r.schema_version=2 and (c.admitted is true or c.submission_id is null)
  ) then
    insert into public.custom_account_competition_admissions(submission_id,account_id,challenge_id,ruleset_version,admitted)
    values(new.submission_id,new.account_id,v_challenge,v_ruleset,true)
    on conflict (account_id,challenge_id,ruleset_version) where admitted and account_id is not null do nothing;
    if found then return new; end if;
  end if;
  insert into public.custom_account_competition_admissions(submission_id,account_id,challenge_id,ruleset_version,admitted)
    values(new.submission_id,new.account_id,v_challenge,v_ruleset,false);
  return new;
end
$classify$;
revoke all on function public.classify_custom_account_completion() from public,anon,authenticated,service_role;
grant execute on function public.classify_custom_account_completion() to service_role;
create trigger custom_account_completion_classification after insert on public.custom_result_account_links
for each row execute function public.classify_custom_account_completion();

create or replace function public.custom_lineup_v2_eligible_scores_v1(p_challenge_id text)
returns table (submission_id text, points numeric, slot_points numeric[], created_at timestamptz)
language sql stable security invoker set search_path = ''
as $function$
with scored as materialized (
  select ab.attempt_id, count(*) as n, sum(ab.awarded_points) as total,
    array_agg(ab.awarded_points order by ab.pitch_number) as slot_points,
    jsonb_agg(jsonb_build_object(
      'pitchNumber',ab.pitch_number,'initials',ab.initials,'outcome',ab.outcome,
      'hintsRevealed',ab.hints_revealed,'wrongGuesses',ab.wrong_guesses,
      'resolution',ab.resolution) order by ab.pitch_number) as facts
  from public.custom_nine_at_bat_results ab
  where ab.challenge_id = p_challenge_id
    and ab.schema_version = 2 and ab.ruleset_version = 'points-v4'
  group by ab.attempt_id
), valid_completed as materialized (
  select done.submission_id, (done.summary ->> 'points')::numeric as points,
         done.completed_at_bats, done.created_at
  from public.custom_nine_completed_results done
  join public.custom_nine_issued_challenges issued
    on issued.puzzle_id = done.challenge_id
   and issued.schema_version = 2 and issued.ruleset_version = 'points-v4'
  where done.challenge_id = p_challenge_id
    and done.schema_version = 2 and done.ruleset_version = 'points-v4'
    and not exists (select 1 from public.custom_account_competition_admissions c
      where c.submission_id=done.submission_id and not c.admitted)
    and jsonb_array_length(done.completed_at_bats) = jsonb_array_length(issued.canonical_player_ids)
), noncreator as materialized (
  select ledger.attempt_id::text as submission_id,ledger.terminal_at_bats
  from public.custom_nine_attempt_states ledger
  where ledger.challenge_id = p_challenge_id
    and ledger.creator_seen is false and ledger.status = 'completed'
    and ledger.completed_at is not null
)
select done.submission_id,done.points,scored.slot_points,done.created_at
from valid_completed done
join noncreator ledger
  on ledger.submission_id = done.submission_id
 and ledger.terminal_at_bats = done.completed_at_bats
join scored on scored.attempt_id = done.submission_id
where scored.n = jsonb_array_length(done.completed_at_bats)
  and scored.total = done.points and scored.facts = done.completed_at_bats;
$function$;
revoke all on function public.custom_lineup_v2_eligible_scores_v1(text)
  from public, anon, authenticated, service_role;
grant execute on function public.custom_lineup_v2_eligible_scores_v1(text) to service_role;

