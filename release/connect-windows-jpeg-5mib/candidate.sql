begin;
-- Limit selector only. Call after the dispatcher has authenticated the device,
-- locked the row, and verified entitlement, version and media integrity.
create function neo_private.campaign_single_jpeg_limit_candidate(
 p_enabled boolean, p_eligible_version boolean, p_capabilities jsonb,
 p_kind text, p_mime text
) returns integer language sql immutable set search_path=pg_catalog as $$
 select case when p_enabled is true and p_eligible_version is true
  and p_capabilities->'jpeg_single_5mib_v1' = 'true'::jsonb
  and p_kind='image' and p_mime='image/jpeg' then 5242880 else 1048576 end
$$;
revoke all on function neo_private.campaign_single_jpeg_limit_candidate(boolean,boolean,jsonb,text,text) from public,anon,authenticated;
commit;
