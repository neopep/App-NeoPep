begin;
create function public.neo_campaign_app_report_014(p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid();
 campaign_key uuid;
 publication_key uuid;
 search_term text:=left(btrim(coalesce(p_data->>'search','')),100);
 history_user uuid;
 report_offset integer:=least(10000,greatest(0,coalesce((p_data->>'offset')::integer,0)));
 report_filter text:=coalesce(p_data->>'filter','all');
 result jsonb;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
    or coalesce(auth.jwt()->>'iss','') not in ('https://qnuluspqfazdppciermw.supabase.co/auth/v1','https://qnuluspqfazdppciermw.supabase.co/auth/v1/') then
  raise exception 'campaign_report_admin_required' using errcode='42501';
 end if;
 if p_action='product_photo_captions' then
  return to_jsonb(to_regprocedure('neo_private.campaign_product_photo_caption_014(jsonb)') is not null);
 end if;
 if p_action='selected_users_ready' then
  return to_jsonb(to_regprocedure('neo_private.campaign_selected_users_ready_014()') is not null);
 end if;
 if p_action='users' then
  if to_regprocedure('neo_private.campaign_selected_users_ready_014()') is null then
   raise exception 'campaign_selected_users_unavailable' using errcode='55000';end if;
  if length(search_term)<2 and not (p_data ? 'selected') then return '[]'::jsonb;end if;
  return (select coalesce(jsonb_agg(to_jsonb(directory) order by lower(directory.name),directory.id),'[]')
   from (select u.id,coalesce(nullif(profile.data->'profile'->>'name',''),'Conta sem nome') name, u.email
    from auth.users u join neo_private.campaign_test_accounts t on t.user_id=u.id and t.enabled left join public.neo_profiles profile on profile.user_id=u.id
    where (coalesce(p_data->'selected' ? u.id::text,false)) or (length(search_term)>=2 and
     (strpos(lower(coalesce(u.email,'')),lower(search_term))>0 or strpos(lower(coalesce(profile.data->'profile'->>'name','')),lower(search_term))>0))
    order by lower(coalesce(profile.data->'profile'->>'name','')),u.id offset report_offset limit 26) directory);
 end if;
 if p_action='plans' then
  return (select coalesce(jsonb_agg(plan order by plan),'[]') from (select distinct plan from neo_private.campaign_plans) as plans);
 end if;
 if p_action is distinct from 'results' or report_filter not in ('all','viewed','clicked','not_viewed','push_processed','push_failed','push_pending','push_unavailable','push_unauthorized') then
  raise exception 'campaign_report_invalid_action' using errcode='22023';
 end if;
 campaign_key:=(p_data->>'campaign_id')::uuid;
 publication_key:=(p_data->>'publication_id')::uuid;
 history_user:=(p_data->>'history_user_id')::uuid;
 if not exists(select 1 from neo_private.campaign_app_groups g where g.campaign_id=campaign_key and g.owner_id=actor)
 or (publication_key is not null and not exists(select 1 from neo_private.campaign_app_publications p where p.id=publication_key and p.campaign_id=campaign_key)) then
  raise exception 'campaign_report_unavailable' using errcode='42501';
 end if;
 with events as (
  select r.user_id,r.displayed_at,null::timestamptz clicked_at
  from neo_private.campaign_app_publications p
  join neo_private.campaign_test_batches b on b.editor_id=p.id and b.owner_id=actor
  join neo_private.campaign_test_recipients r on r.batch_id=b.id
  where p.campaign_id=campaign_key and (publication_key is null or p.id=publication_key)
 ), audience as (
  select distinct user_id from events
 ), push_totals as (
  select null::uuid user_id,0 push_accepted,0 push_failed,0 push_unavailable,0 push_pending where false
 ), stats as (
  select user_id,count(displayed_at) views,count(clicked_at) clicks,min(displayed_at) first_view,max(displayed_at) last_view
  from events where displayed_at is not null group by user_id
 ), found as (
  select u.user_id,false push_unauthorized,coalesce(s.views,0) views,coalesce(s.clicks,0) clicks,s.first_view,s.last_view,coalesce(nullif(p.data->'profile'->>'name',''),'Conta sem nome') as name,cp.plan,coalesce(pt.push_accepted,0) push_accepted,coalesce(pt.push_failed,0) push_failed,
   coalesce(pt.push_pending,0) push_pending,coalesce(pt.push_unavailable,0) push_unavailable
  from (select user_id from audience union select user_id from stats) u
  left join stats s using(user_id) left join public.neo_profiles p using(user_id)
  left join neo_private.campaign_plans cp using(user_id) left join push_totals pt using(user_id)
 ), page as (
  select name,plan,views,clicks,first_view,last_view,user_id,push_accepted,push_failed,push_unavailable,push_pending,push_unauthorized from found
  where (report_filter<>'clicked' or clicks>0) and (report_filter<>'viewed' or views>0) and (report_filter<>'not_viewed' or views=0) and (report_filter<>'push_processed' or push_accepted>0)
  and (report_filter<>'push_failed' or push_failed>0) and (report_filter<>'push_pending' or push_pending>0)
  and (report_filter<>'push_unavailable' or push_unavailable>0) and (report_filter<>'push_unauthorized' or push_unauthorized)
  and (search_term='' or strpos(lower(name),lower(search_term))>0)
  order by lower(name),user_id offset report_offset limit 26
 )
 select jsonb_build_object('eligible', (select count(*) from audience),
  'not_viewed',(select count(*) from audience a where not exists(select 1 from stats s where s.user_id=a.user_id)),
  'views',coalesce((select sum(views) from stats),0),
  'viewers',(select count(*) from stats),'clickers',(select count(*) from stats where clicks>0),
  'has_more',(select count(*)>25 from page),
  'eligible_viewers',(select count(*) from stats s join audience a using(user_id)),
  'push_accepted',(select coalesce(sum(push_accepted),0) from push_totals),
  'push_failed',(select coalesce(sum(push_failed),0) from push_totals),
  'push_unavailable',(select coalesce(sum(push_unavailable),0) from push_totals),
  'push_unauthorized',(select count(*) from found where push_unauthorized),
  'push_pending',(select coalesce(sum(push_pending),0) from push_totals),
  'timeline',(select coalesce(jsonb_agg(to_jsonb(t) order by displayed_at desc),'[]')
    from (select displayed_at,clicked_at from events where history_user is not null and user_id=history_user
    and displayed_at is not null order by displayed_at desc limit 50) t),
  'rows',(select coalesce(jsonb_agg(to_jsonb(u) order by lower(u.name),u.user_id),'[]') from
   (select * from page order by lower(name),user_id limit 25) u)) into result;
 return result;
end $$;
revoke all on function public.neo_campaign_app_report_014(text,jsonb) from public,anon,authenticated;
grant execute on function public.neo_campaign_app_report_014(text,jsonb) to authenticated;
commit;
