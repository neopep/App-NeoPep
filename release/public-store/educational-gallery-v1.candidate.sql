-- Requires the educational projection and the existing verified gallery.
begin;
create function public.neo_public_educational_gallery_v1(p_id uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog
begin atomic
 select case when p_id is not null and
  jsonb_array_length(public.neo_public_educational_display_v1(p_id)->'items')=1
 then public.neo_public_shop_gallery(p_id) else '[]'::jsonb end;
end;
revoke all on function public.neo_public_educational_gallery_v1(uuid)
 from public,anon,authenticated,service_role;
commit;
