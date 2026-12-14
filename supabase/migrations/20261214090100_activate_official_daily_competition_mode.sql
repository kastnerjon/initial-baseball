-- Run only after classifying the complete existing publication inventory by
-- exact immutable ID and verifying that issuance-bound readers are serving.
-- Pause editorial issuance for the cutover. A NULL from an unclassified row
-- or an old writer aborts before application roles gain access to the new RPC.
begin;

alter table public.official_daily_publications
  alter column competition_mode set not null;

revoke execute on function public.issue_official_daily_editorial_draft(uuid, integer, jsonb)
  from service_role;
grant execute on function public.issue_official_daily_editorial_draft_v2(uuid, integer, jsonb)
  to service_role;

commit;
