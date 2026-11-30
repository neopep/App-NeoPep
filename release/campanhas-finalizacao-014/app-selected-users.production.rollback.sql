begin;
CREATE OR REPLACE FUNCTION neo_private.campaign_app_settings_valid(s jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case when jsonb_typeof(s) is distinct from 'object' then false else coalesce(
  (s-array['audience','targets','popup_enabled','push_requested','frequency_hours','max_views','priority','weekdays','opens_at','closes_at','ends_local'])='{}'::jsonb
  and s->>'audience' in ('all','plan','segment')
  and jsonb_typeof(s->'targets')='array'
  and case when jsonb_typeof(s->'targets')='array' then jsonb_array_length(s->'targets')<=20
    and (s->>'audience'='all' and jsonb_array_length(s->'targets')=0 or s->>'audience'<>'all' and jsonb_array_length(s->'targets')>=1)
    and not exists(select 1 from jsonb_array_elements(s->'targets') x where jsonb_typeof(x)<>'string'
     or (s->>'audience'='plan' and x#>>'{}' !~ '^[A-Za-z0-9_.-]{1,50}$')
     or (s->>'audience'='segment' and x#>>'{}' not in ('recent','established','community')))
    else false end
  and jsonb_typeof(s->'popup_enabled')='boolean' and jsonb_typeof(s->'push_requested')='boolean'
  and (s->'popup_enabled'='true'::jsonb or s->'push_requested'='true'::jsonb)
  and case when s->>'frequency_hours'~'^[0-9]{1,4}$' then (s->>'frequency_hours')::int between 1 and 8760 else false end
  and case when s->>'max_views'~'^[0-9]{1,3}$' then (s->>'max_views')::int between 1 and 100 else false end
  and case when s->>'priority'~'^[0-9]{1,3}$' then (s->>'priority')::int between 0 and 100 else false end
  and case when jsonb_typeof(s->'weekdays')='array' then jsonb_array_length(s->'weekdays') between 1 and 7
   and not exists(select 1 from jsonb_array_elements_text(s->'weekdays') d where d is null or d!~'^[0-6]$') else false end
  and s->>'opens_at'~'^([01][0-9]|2[0-3]):[0-5][0-9]$'
  and s->>'closes_at'~'^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'
  and s->>'opens_at'<s->>'closes_at'
  and (coalesce(s->>'ends_local','')='' or s->>'ends_local'~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'),false) end
$function$
;
CREATE OR REPLACE FUNCTION neo_private.campaign_matches(c neo_private.campaigns, p_account uuid, p_now timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog'
AS $function$
 select not exists(select 1 from neo_private.campaign_app_official_batches b
   join neo_private.campaign_app_publications p on p.id=b.editor_id
   join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
   where b.publication_campaign_id=c.id and (g.paused_at is not null or g.archived_at is not null or g.deleted_at is not null or p.deleted_at is not null))
   and c.status='active' and coalesce(c.starts_at,'-infinity')<=p_now and coalesce(c.ends_at,'infinity')>p_now
  and extract(dow from (p_now at time zone c.timezone))::integer=any(c.weekdays)
  and (p_now at time zone c.timezone)::time>=c.opens_at and (p_now at time zone c.timezone)::time<c.closes_at
  and exists(select 1 from auth.users u where u.id=p_account and
   (c.audience='all' or (c.audience='plan' and exists (
    select 1 from neo_private.campaign_plans p where p.user_id=u.id and p.plan=any(c.targets)))
   or (c.audience='segment' and (
    ('recent'=any(c.targets) and u.created_at>=p_now-interval '30 days')
    or ('established'=any(c.targets) and u.created_at<p_now-interval '30 days')
    or ('community'=any(c.targets) and exists(select 1 from neo_private.community_members where user_id=u.id))))))
  and (c.content_id is null or neo_private.campaign_destination(c.kind,c.content_id) is not null)
$function$
;
drop function neo_private.campaign_selected_users_ready_014();
commit;
