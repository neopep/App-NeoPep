-- Apply only after health candidate, on matching definitions. Never discard audit history.
begin;
set local lock_timeout='5s';
do $guard$
declare a text:=pg_get_functiondef('public.neo_connect_admin(text,jsonb)'::regprocedure);
 d text:=pg_get_functiondef('public.neo_connect_device(text,uuid,text,jsonb)'::regprocedure);
begin
 if md5(a)<>'99ebbd9613cdfc6a6e154a26ffd135b3' or md5(d)<>'7edeeec0df82e290b52af856c66aebcb' then raise exception 'connect_contract_changed';end if;
 if exists(select 1 from neo_private.connect_wa_reconnect_requests) then raise exception 'connect_command_history_requires_review';end if;
 a:=replace(a,$new$ if p_action in ('wa_reconnect_request','wa_reconnect_status') then
  return neo_private.connect_wa_reconnect_admin(p_action,p_data);
 end if;
 target:=(p_data->>'id')::uuid;$new$,$old$ target:=(p_data->>'id')::uuid;$old$);
 d:=replace(d,$new$ if p_action in ('wa_reconnect_claim','wa_reconnect_finish') then
  return neo_private.connect_wa_reconnect_device(p_action,p_device,p_secret,p_data);
 end if;
 key_hash:=sha256(convert_to(p_secret,'UTF8'));$new$,$old$ key_hash:=sha256(convert_to(p_secret,'UTF8'));$old$);
 if md5(a)<>'36f624e0e21966c8dae379c04efe26dd' or md5(d)<>'27738609dc61f30d29a39afbe0a471c7' then raise exception 'connect_command_rollback_mismatch';end if;
 execute a;execute d;
end
$guard$;
drop function neo_private.connect_wa_reconnect_admin(text,jsonb);
drop function neo_private.connect_wa_reconnect_device(text,uuid,text,jsonb);
drop table neo_private.connect_wa_reconnect_requests;
notify pgrst,'reload schema';
commit;
