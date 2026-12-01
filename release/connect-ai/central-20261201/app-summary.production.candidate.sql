begin;
create function public.neo_campaign_app_summary_mcp_v1(p_data jsonb)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid();
 campaign_key uuid;
 publication_key uuid;
 result jsonb;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
    or coalesce(auth.jwt()->>'iss','') not in ('https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1','https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1/') then
  raise exception 'campaign_report_admin_required' using errcode='42501';
 end if;
 campaign_key:=(p_data->>'campaign_id')::uuid;
 publication_key:=(p_data->>'publication_id')::uuid;
 if jsonb_typeof(p_data) is distinct from 'object' or (p_data-array['campaign_id','publication_id'])<>'{}'::jsonb then
  raise exception 'invalid_summary' using errcode='22023'; end if;
 if not exists(select 1 from neo_private.campaign_app_groups g where g.campaign_id=campaign_key and g.owner_id=actor)
 or (publication_key is not null and not exists(select 1 from neo_private.campaign_app_publications p where p.id=publication_key and p.campaign_id=campaign_key)) then
  raise exception 'campaign_report_unavailable' using errcode='42501';
 end if;
 with batches as (
  select b.publication_campaign_id
  from neo_private.campaign_app_publications p
  join neo_private.campaign_app_official_batches b on b.editor_id=p.id and b.owner_id=actor
  where p.campaign_id=campaign_key and (publication_key is null or p.id=publication_key)
 ), events as (
  select r.user_id,r.displayed_at,r.clicked_at from neo_private.campaign_impressions r
  join batches b on b.publication_campaign_id=r.campaign_id
 ), audience as (
  select p.user_id from public.neo_profiles p where exists (
   select 1 from batches b join neo_private.campaigns c on c.id=b.publication_campaign_id
   where neo_private.campaign_matches(c,p.user_id,statement_timestamp())
  ) and exists(select 1 from public.neo_consents k where k.user_id=p.user_id and k.purpose='terms' and k.version='2026-11-v1' and k.granted)
 ), push_jobs as (
  select d.user_id,j.device_id,case when j.outcome='sent' then 'accepted'
   when j.outcome='gone' then 'unavailable'
   when j.outcome='failed' or (j.outcome is null and (j.attempts>=3 or j.expires_at<=now()) and coalesce(j.lease_until,'-infinity')<=now()) then 'failed'
   else 'pending' end as status
  from neo_private.campaign_push_delivery j join batches b on b.publication_campaign_id=j.campaign_id
  join neo_private.push_devices d on d.id=j.device_id
 ), push_totals as (
  select user_id,count(*) filter(where status='accepted') push_accepted,count(*) filter(where status='failed') push_failed,
    count(*) filter(where status='unavailable') push_unavailable,count(*) filter(where status='pending') push_pending
  from push_jobs group by user_id
 ), stats as (
  select user_id,count(displayed_at) views,count(clicked_at) clicks,count(*) impression_rows
  from events where displayed_at is not null group by user_id
 ), unauthorized as (
  select u.user_id from audience u where exists(select 1 from audience a where a.user_id=u.user_id)
    and exists(select 1 from batches b join neo_private.campaigns c on c.id=b.publication_campaign_id
       where c.push_requested and neo_private.campaign_matches(c,u.user_id,statement_timestamp()))
    and not exists(select 1 from neo_private.campaign_push_opt_in o join neo_private.push_devices d using(user_id) where o.user_id=u.user_id)
 )
 select jsonb_build_object('eligible', (select count(*) from audience),
  'not_viewed',(select count(*) from audience a where not exists(select 1 from stats s where s.user_id=a.user_id)),
  'views',coalesce((select sum(views) from stats),0),
  'viewers',(select count(*) from stats),'clickers',(select count(*) from stats where clicks>0),
  'eligible_viewers',(select count(*) from stats s join audience a using(user_id)),
  'push_accepted',(select coalesce(sum(push_accepted),0) from push_totals),
  'push_failed',(select coalesce(sum(push_failed),0) from push_totals),
  'push_unavailable',(select coalesce(sum(push_unavailable),0) from push_totals),
  'push_unauthorized',(select count(*) from unauthorized),
  'push_pending',(select coalesce(sum(push_pending),0) from push_totals)) into result;
 return result;
end $$;
revoke all on function public.neo_campaign_app_summary_mcp_v1(jsonb) from public,anon,authenticated;
grant execute on function public.neo_campaign_app_summary_mcp_v1(jsonb) to authenticated;
commit;
