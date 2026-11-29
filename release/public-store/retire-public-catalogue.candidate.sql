-- Apply after verifying grants and the anonymous storefront rollback plan.
begin;
do $$
declare signature text;
begin
 foreach signature in array array[
  'public.neo_public_educational_display_v1(uuid)',
  'public.neo_admin_educational_display_v1(uuid,boolean)',
  'public.neo_public_shop_information(uuid)',
  'public.neo_public_shop_gallery(uuid)',
  'public.neo_public_educational_gallery_v1(uuid)',
  'public.neo_public_commercial_catalogue_v1(uuid)',
  'public.neo_commercial_start_cart(uuid)',
  'public.neo_enroll_commercial_account(uuid)',
  'public.neo_commercial_account()',
  'public.neo_manage_commercial_account(uuid,boolean)',
  'public.neo_commercial_order(uuid,jsonb)',
  'public.neo_commercial_order_status(uuid)',
  'public.neo_commercial_digital_delivery(uuid,uuid)'
 ] loop
  if to_regprocedure(signature) is not null then
   execute 'revoke execute on function ' || signature || ' from public, anon, authenticated';
  end if;
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
