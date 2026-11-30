begin;
drop function if exists public.neo_campaign_product_draft_v1(text,jsonb);
notify pgrst,'reload schema';
commit;
