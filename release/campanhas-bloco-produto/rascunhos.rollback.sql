begin;
-- Suspend access while retaining saved revisions and their private artwork.
revoke execute on function public.neo_campaign_product_revision_v1(text,jsonb) from authenticated;
notify pgrst,'reload schema';
commit;
