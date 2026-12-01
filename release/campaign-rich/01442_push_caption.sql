CREATE OR REPLACE FUNCTION neo_private.campaign_push_caption_01442(p_blocks jsonb, p_body text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
 WITH blocks AS (
   SELECT b,ord FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_blocks)='array' THEN p_blocks ELSE '[]'::jsonb END) WITH ORDINALITY AS a(b,ord)
 ), candidates AS (
   SELECT 0 AS priority,ord,0::bigint AS slot,b->>'text' AS content FROM blocks
    WHERE b->>'type'='text' AND b->>'id' ~ '^(01421000|01432001|01432002)-'
   UNION ALL
   SELECT 1,ord,0,b->>'text' FROM blocks WHERE b->>'type' IN ('image','file','product','product_draft','document','community','text','link')
   UNION ALL
   SELECT 1,ord,m.slot,m.photo->>'caption' FROM blocks
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(b->'product_media')='array' THEN b->'product_media' ELSE '[]'::jsonb END) WITH ORDINALITY AS m(photo,slot)
    WHERE b->>'type'='product_draft'
   UNION ALL
   SELECT 2,0,0,p_body
 ), cleaned AS (
   SELECT priority,ord,slot,btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(content,''),'(https?://|www\.)[^[:space:]]+','','gi'),'[*_~\x60]','','g'),'[[:space:][:cntrl:]]+',' ','g')) AS caption FROM candidates
 )
 SELECT CASE WHEN char_length(caption)>160 THEN rtrim(left(caption,159))||'…' ELSE caption END
 FROM cleaned WHERE caption<>'' ORDER BY priority,ord,slot LIMIT 1
$function$
;
REVOKE ALL ON FUNCTION neo_private.campaign_push_caption_01442(jsonb,text) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.neo_campaign_push_claim()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare result jsonb;
begin
 if coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb->>'role' is distinct from 'service_role'
 then raise exception 'Somente o worker.' using errcode='42501';end if;
 insert into neo_private.campaign_push_delivery(campaign_id,device_id,expires_at)
 select c.id,d.id,least(now()+interval '1 hour',c.ends_at)
 from neo_private.campaigns c cross join neo_private.campaign_push_opt_in o
 join neo_private.push_devices d on d.user_id=o.user_id
 where c.status='active' and c.push_requested and neo_private.campaign_matches(c,d.user_id,now())
 and exists(select 1 from public.neo_consents x where x.user_id=d.user_id and x.purpose='terms' and x.version='2026-11-v1' and x.granted)
 and exists(select 1 from public.neo_profiles x where x.user_id=d.user_id)
 and not exists(select 1 from neo_private.campaign_push_delivery j where j.campaign_id=c.id and j.device_id=d.id)
 order by c.priority desc,c.updated_at desc,c.id,d.id limit 100
 on conflict(campaign_id,device_id) do nothing;
 with picked as (
  select j.id from neo_private.campaign_push_delivery j join neo_private.push_devices d on d.id=j.device_id
  join neo_private.campaigns c on c.id=j.campaign_id
  join neo_private.campaign_push_opt_in o on o.user_id=d.user_id
  where current_setting('request.jwt.claims',true)::jsonb->>'role'='service_role'
   and c.status='active' and c.push_requested and neo_private.campaign_matches(c,d.user_id,now())
   and j.outcome is null and j.attempts<3 and j.expires_at>now() and coalesce(j.lease_until,'-infinity')<now()
   and exists(select 1 from public.neo_consents x where x.user_id=d.user_id and x.purpose='terms' and x.version='2026-11-v1' and x.granted)
  order by j.expires_at,j.id limit 20 for update of j skip locked
 ), claimed as (
  update neo_private.campaign_push_delivery j set lease_until=now()+interval '5 minutes',attempts=j.attempts+1
  from picked where j.id=picked.id returning j.id,j.device_id,j.campaign_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',j.id,'endpoint',d.endpoint,'keys',d.keys,'kind','campaign','body',neo_private.campaign_push_caption_01442(to_jsonb(c)->'rich_blocks',c.body))),'[]')
 into result from claimed j join neo_private.push_devices d on d.id=j.device_id join neo_private.campaigns c on c.id=j.campaign_id;
 return result;
end $function$
;
