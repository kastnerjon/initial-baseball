-- Only signed-in Public saves use this entry point. Share the issuance lock with
-- ordinary Unlisted saves. A concurrent loser receives only the original receipt.
create function public.issue_community_draft_v1(
  p_account_id uuid, p_draft_id uuid, p_expected_revision integer,
  p_expected_payload jsonb, p_issued_row jsonb, p_expected_byline text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  first_save boolean;
  receipt jsonb;
  listing jsonb;
begin
  select issued_puzzle_id is null into first_save from public.account_custom_lineup_drafts
    where account_id=p_account_id and draft_id=p_draft_id and discarded_at is null for update;
  if not found then return jsonb_build_object('kind','not_found'); end if;

  receipt:=public.issue_account_custom_lineup_draft(
    p_account_id,p_draft_id,p_expected_revision,p_expected_payload,p_issued_row);
  if first_save and receipt->>'kind'='issued' then
    begin
      listing:=public.community_owner_v1(receipt->>'puzzleId',p_account_id,'submit',0,
        p_issued_row->>'display_title',p_expected_byline);
      if listing->>'state'='pending' then
        return receipt || '{"submitted":true}'::jsonb;
      end if;
    exception when others then
      -- Roll back only the optional listing, preserving the immutable friend link.
      raise warning 'Optional community submission failed (%)',sqlstate;
    end;
  end if;
  return receipt;
end;
$$;
revoke all on function public.issue_community_draft_v1(uuid,uuid,integer,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.issue_community_draft_v1(uuid,uuid,integer,jsonb,jsonb,text) to service_role;
