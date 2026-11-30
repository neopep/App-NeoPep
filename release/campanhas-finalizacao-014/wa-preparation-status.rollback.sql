begin;
drop function public.neo_campaign_wa_preparation_status_v1(uuid[]);
drop function neo_private.campaign_wa_preparation_state_01429(uuid);
notify pgrst,'reload schema';
commit;
