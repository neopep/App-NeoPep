-- Apply after verified-information-candidate.sql. Grants remain closed by default.
begin;
create function public.neo_public_shop_information(p_id uuid default null)
returns jsonb language sql stable security definer set search_path=pg_catalog
begin atomic
 select neo_private.shop_public_information(p_id);
end;
revoke all on function public.neo_public_shop_information(uuid) from public,anon,authenticated,service_role;
commit;
