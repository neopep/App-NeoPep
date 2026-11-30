begin;
create function public.neo_campaign_product_publication_check_v1(p_editor uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 actor uuid:=auth.uid();
 saved neo_private.campaign_product_revisions;
 block jsonb;
 product jsonb;
 offer jsonb;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true then
  raise exception 'campaign_editor_owner_required' using errcode='42501';
 end if;
 select * into saved from neo_private.campaign_product_revisions
 where editor_id=p_editor and owner_id=actor order by revision desc limit 1;
 if not found or saved.revision is distinct from p_revision then
  raise exception 'campaign_editor_revision_changed' using errcode='40001';
 end if;
 for block in select value from jsonb_array_elements(saved.draft->'blocks') loop
  if block->>'type' is distinct from 'product_draft' then continue; end if;
  product:=public.neo_campaign_product_draft_v1('get',jsonb_build_object('id',block->>'ref'));
  if product is null or product->>'visibility' is distinct from 'public'
   or product->'hidden' is distinct from 'false'::jsonb or product->'active' is distinct from 'true'::jsonb
   or coalesce((product->>'stock')::int,0)<=0 or coalesce((product->>'price_cents')::int,0)<=0 then
   return jsonb_build_object('ready',false,'reason','product_unavailable');
  end if;
  offer:=product->'offer';
  if offer is not null and offer->>'valid_until' is not null
   and (offer->>'valid_until')::timestamptz<=statement_timestamp() then
   return jsonb_build_object('ready',false,'reason','offer_expired');
  end if;
  if exists(select 1 from jsonb_array_elements(block->'product_media') photo
   where photo->>'source' is distinct from 'gallery' or not coalesce((product->'gallery') ? (photo->>'path'),false)) then
   return jsonb_build_object('ready',false,'reason','media_revalidation_required');
  end if;
 end loop;
 -- Availability does not establish authorization for publication or delivery.
 return jsonb_build_object('ready',false,'reason','publication_authorization_unavailable');
end;
$$;
revoke all on function public.neo_campaign_product_publication_check_v1(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.neo_campaign_product_publication_check_v1(uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
