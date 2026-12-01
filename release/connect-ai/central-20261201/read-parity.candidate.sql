-- CANDIDATE ONLY: do not install until both native and MCP regression tests pass.
-- Preserve the exact current body and grants of each environment. No data mutation.
-- The normal historical 'load' intentionally keeps its existing semantics.
begin;
do $candidate$
declare
 project text;
 expected text;
 ddl text;
 a text:=$anchor$'archived_at',parent.archived_at,'paused_at',parent.paused_at,'default_destination',parent.default_destination,$anchor$;
 b text:=$anchor$if p_action='load' then
  if private_latest.editor_id is not null then return (to_jsonb(private_latest)-'owner_id'-'request_id')||jsonb_build_object('productRemote',true);end if;$anchor$;
begin
 select project_ref into strict project from neo_private.connect_ai_environment;
 expected:=case project
  when 'qnuluspqfazdppciermw' then '8ab2a0ebdf4e1329a2c060e604af628f'
  when 'cpslafpzjtbpmoxxysaa' then 'f5279c540318fe462a264c00ac59cf89'
  else null end;
 select pg_get_functiondef(to_regprocedure('public.neo_campaign_central_v1(text,jsonb)')) into ddl;
 if expected is null or ddl is null or md5(ddl)<>expected then
  raise exception 'connect_ai_read_parity_base_changed';
 end if;
 if (length(ddl)-length(replace(ddl,a,'')))/length(a)<>1
 or (length(ddl)-length(replace(ddl,b,'')))/length(b)<>1
 or position('if parent.deleted_at is not null and p_action<>''load'' then' in ddl)=0
 or position('if publication.deleted_at is not null and p_action<>''load'' then' in ddl)=0 then
  raise exception 'connect_ai_read_parity_contract_changed';
 end if;
 ddl:=replace(ddl,a,'''deleted_at'',parent.deleted_at,'||a);
 ddl:=replace(ddl,b,replace(b,'if p_action=''load'' then','if p_action in (''load'',''connect_ai_load'') then'));
 execute ddl;
end;
$candidate$;
commit;
