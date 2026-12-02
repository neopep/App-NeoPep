-- Apply after App and media consent. Existing connections retain exact scopes.
begin;
set local lock_timeout='5s';
do $guard$ begin
 if (select project_ref from neo_private.connect_ai_environment) is distinct from 'cpslafpzjtbpmoxxysaa'
 or position('register_app_media' in pg_get_functiondef('public.neo_connect_ai_connections(text,uuid,text,text)'::regprocedure))=0
 then raise exception 'critical_oauth_baseline_mismatch'; end if;
end $guard$;

alter table neo_private.connect_ai_environment
 add column critical_manage_enabled boolean not null default false,
 add column critical_publish_enabled boolean not null default false,
 add column critical_control_enabled boolean not null default false;
grant select (critical_manage_enabled,critical_publish_enabled,critical_control_enabled)
 on neo_private.connect_ai_environment to neo_connect_ai_broker;

create function neo_private.connect_ai_scope_valid(text[]) returns boolean
language sql immutable strict set search_path=pg_catalog as $$
 select coalesce(
  (array_to_string($1,' ','INVALID') ~
   '^campaigns:read( campaigns:drafts( campaigns:media)?( campaigns:app-drafts)?)?( campaigns:manage)?( campaigns:publish)?( connect:control)?$')
  and $1 <@ array['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts','campaigns:manage','campaigns:publish','connect:control']
  and array_position($1,null) is null and array_ndims($1)=1, false)
$$;
revoke all on function neo_private.connect_ai_scope_valid(text[]) from public,anon,authenticated;
alter table neo_private.connect_ai_connections
 drop constraint connect_ai_connections_scopes_check,
 add constraint connect_ai_connections_scopes_check check (neo_private.connect_ai_scope_valid(scopes));

create function public.neo_connect_ai_register_critical_v1(p_client text,p_label text,p_scopes text[]) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid:=auth.uid(); config neo_private.connect_ai_environment; item neo_private.connect_ai_connections;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or neo_private.campaign_admin_allowed() is distinct from true then
  raise exception 'critical_oauth_unauthorized' using errcode='42501';
 end if;
 if neo_private.connect_ai_scope_valid(p_scopes) is distinct from true or
  not p_scopes && array['campaigns:manage','campaigns:publish','connect:control']
 then raise exception 'critical_oauth_invalid_scopes' using errcode='22023'; end if;
 select * into config from neo_private.connect_ai_environment
 where project_ref='cpslafpzjtbpmoxxysaa' for share;
 if not found
 or ('campaigns:manage'=any(p_scopes) and not config.critical_manage_enabled)
 or ('campaigns:publish'=any(p_scopes) and not config.critical_publish_enabled)
 or ('connect:control'=any(p_scopes) and not config.critical_control_enabled)
 or ('campaigns:drafts'=any(p_scopes) and not config.drafts_enabled)
 or ('campaigns:media'=any(p_scopes) and not config.media_enabled)
 or ('campaigns:app-drafts'=any(p_scopes) and not (config.app_read_enabled and config.app_drafts_enabled))
 then raise exception 'critical_oauth_disabled' using errcode='42501'; end if;
 insert into neo_private.connect_ai_connections(owner_id,client_id,label,scopes)
 values(actor,p_client,btrim(p_label),p_scopes) returning * into item;
 return to_jsonb(item);
end $$;
revoke all on function public.neo_connect_ai_register_critical_v1(text,text,text[]) from public,anon,authenticated;
grant execute on function public.neo_connect_ai_register_critical_v1(text,text,text[]) to authenticated;
commit;
