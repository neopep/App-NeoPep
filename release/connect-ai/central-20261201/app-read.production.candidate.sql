-- CANDIDATE: isolated App read contract for Production. Gate off, no changes to native editor/dispatch.
begin;
do $guard$ begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) is distinct from 'c41b803181c6863f83940268cc4ea3b2'
 or md5(pg_get_functiondef('neo_private.campaign_app_central(text,jsonb)'::regprocedure)) is distinct from '0e54e74c88dc959f9dcd7cd1d6fd5edc'
 or to_regprocedure('public.neo_connect_ai_app_read_v1(uuid,text,jsonb)') is not null
 or exists(select 1 from information_schema.columns where table_schema='neo_private' and table_name='connect_ai_environment' and column_name='app_read_enabled')
 then raise exception 'production_app_read_base_changed';end if;
end $guard$;
alter table neo_private.connect_ai_environment add column app_read_enabled boolean not null default false;
create function public.neo_connect_ai_app_read_v1(p_connection_id uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare actor uuid:=auth.uid();
 parent neo_private.campaign_app_groups;
 pub neo_private.campaign_app_publications;
 campaign_key uuid;
 publication_key uuid;
 result jsonb;
 offset_value integer;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or not coalesce(neo_private.campaign_admin_allowed(),false)
 then raise exception 'connect_ai_app_admin_required' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa' and app_read_enabled for share;
 if not found then raise exception 'connect_ai_app_read_disabled' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
 where c.id=p_connection_id and c.owner_id=actor and c.revoked_at is null and c.expires_at>now()
 and s.expires_at>now() and c.scopes @> array['campaigns:read']::text[] for share of c,s;
 if not found then raise exception 'connect_ai_app_read_scope_required' using errcode='42501';end if;
 if p_action is null or p_action not in ('list','get','load') or jsonb_typeof(p_data) is distinct from 'object'
 then raise exception 'connect_ai_app_read_invalid' using errcode='22023';end if;
 if p_action='list' then
  if (p_data-array['offset'])<>'{}'::jsonb then raise exception 'connect_ai_app_read_invalid' using errcode='22023';end if;
  offset_value:=coalesce((p_data->>'offset')::integer,0);
  if offset_value not between 0 and 10000 then raise exception 'connect_ai_app_read_invalid' using errcode='22023';end if;
  return public.neo_campaign_central_v1('app_list',jsonb_build_object('offset',offset_value));
 end if;
 if (p_data-(case when p_action='get' then array['campaign_id'] else array['campaign_id','publication_id'] end))<>'{}'::jsonb
 then raise exception 'connect_ai_app_read_invalid' using errcode='22023';end if;
 campaign_key:=(p_data->>'campaign_id')::uuid;
 if campaign_key is null then raise exception 'connect_ai_app_read_invalid' using errcode='22023';end if;
 -- Same lock order as native App Central. No delete can pass between guard and read.
 select * into parent from neo_private.campaign_app_groups where campaign_id=campaign_key and owner_id=actor for update;
 if not found or parent.deleted_at is not null then raise exception 'connect_ai_app_not_found' using errcode='42501';end if;
 if p_action='get' then
  result:=public.neo_campaign_central_v1('app_get',jsonb_build_object('campaign_id',campaign_key));
  if result->>'campaign_id' is distinct from campaign_key::text or jsonb_typeof(result->'publications') is distinct from 'array'
  then raise exception 'connect_ai_app_contract_mismatch' using errcode='55000';end if;
  return (result-'copied_rules'-'publications')||jsonb_build_object('deleted_at',null,'publications',
   coalesce((select jsonb_agg(x.item order by x.ord) from jsonb_array_elements(result->'publications') with ordinality x(item,ord)
    where x.item ? 'deleted_at' and x.item->'deleted_at'='null'::jsonb),'[]'::jsonb));
 end if;
 publication_key:=(p_data->>'publication_id')::uuid;
 if publication_key is null then raise exception 'connect_ai_app_read_invalid' using errcode='22023';end if;
 select * into pub from neo_private.campaign_app_publications where id=publication_key and campaign_id=campaign_key for update;
 if not found or pub.deleted_at is not null then raise exception 'connect_ai_app_not_found' using errcode='42501';end if;
 result:=public.neo_campaign_central_v1('app_load',jsonb_build_object('campaign_id',campaign_key,'publication_id',publication_key));
 if result->>'editor_id' is distinct from publication_key::text or result->>'channel' is distinct from 'app'
 or jsonb_typeof(result->'revision') is distinct from 'number' or jsonb_typeof(result->'draft'->'blocks') is distinct from 'array'
 then raise exception 'connect_ai_app_contract_mismatch' using errcode='55000';end if;
 -- The existing worker still projects allowed fields and checks revision against get.
 -- Never return raw App audience/user IDs, storage paths, arbitrary links or private attachments.
 return jsonb_build_object('editor_id',publication_key,'channel','app','revision',result->'revision',
  'draft',jsonb_build_object('title',result->'draft'->'title','planned_local',result->'draft'->'planned_local',
  'timezone',result->'draft'->'timezone','blocks',coalesce((
    select jsonb_agg(jsonb_build_object('id',b.item->'id','type',b.item->'type','text',b.item->'text',
     'label',b.item->'label','name',b.item->'name',
     'media_path',case when jsonb_typeof(b.item->'media_path')='string' and length(b.item->>'media_path')>0 then '[attachment]' end,
     'url',case when jsonb_typeof(b.item->'url')='string' and length(b.item->>'url')>0 then '[link]' end) order by b.ord)
    from jsonb_array_elements(result->'draft'->'blocks') with ordinality b(item,ord)
    where b.ord<=32 and b.item->>'type' in ('text','image','file','link','product','document','community')
   ),'[]'::jsonb)));
end $fn$;
revoke all on function public.neo_connect_ai_app_read_v1(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.neo_connect_ai_app_read_v1(uuid,text,jsonb) to authenticated;
do $verify$ begin
 if (select app_read_enabled from neo_private.connect_ai_environment) is distinct from false
 or has_function_privilege('anon','public.neo_connect_ai_app_read_v1(uuid,text,jsonb)','execute')
 or not has_function_privilege('authenticated','public.neo_connect_ai_app_read_v1(uuid,text,jsonb)','execute')
 then raise exception 'app_read_privileges_invalid';end if;
 begin
  perform public.neo_connect_ai_app_read_v1(gen_random_uuid(),'list','{}'::jsonb);
  raise exception 'app_read_unauthed_allowed';
 exception when insufficient_privilege then null;
 end;
 if md5(pg_get_functiondef('neo_private.campaign_app_central(text,jsonb)'::regprocedure)) is distinct from '0e54e74c88dc959f9dcd7cd1d6fd5edc'
 or md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) is distinct from 'c41b803181c6863f83940268cc4ea3b2'
 then raise exception 'native_contract_changed';end if;
end $verify$;
commit;
