-- Private documentary designation only. The Edge endpoint verifies the principal allowlist.
begin;
set local lock_timeout='5s';
create function neo_review_private.designation_session(p_actor uuid,p_session uuid,p_action text,p_target uuid,p_expected bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
 if p_actor is null or p_session is null or p_action is null or p_action not in ('status','options','set') then
  raise exception 'Sessão ou ação inválida' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(642917127);
 perform 1 from auth.sessions s where s.id=p_session and s.user_id=p_actor and (s.not_after is null or s.not_after>statement_timestamp()) for share;
 if not found then raise exception 'Sessão inválida' using errcode='42501';end if;
 -- Lock existing membership rows during the operation; no edits to shared tables.
 perform 1 from neo_private.admin_members where user_id=p_actor or (p_action='set' and user_id=p_target) order by user_id for share;
 perform 1 from neo_private.community_moderators where user_id=p_actor or (p_action='set' and user_id=p_target) order by user_id for share;
 return neo_review_private.designation(p_actor,p_action,p_target,p_expected);
end $$;
revoke all on function neo_review_private.designation_session(uuid,uuid,text,uuid,bigint) from public,anon,authenticated,service_role;
create function public.neo_private_review_designation_session(p_actor uuid,p_session uuid,p_action text,p_target uuid,p_expected bigint)
returns jsonb language sql security invoker set search_path=pg_catalog
begin atomic
 select neo_review_private.designation_session(p_actor,p_session,p_action,p_target,p_expected);
end;
revoke all on function public.neo_private_review_designation_session(uuid,uuid,text,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function neo_review_private.designation_session(uuid,uuid,text,uuid,bigint),public.neo_private_review_designation_session(uuid,uuid,text,uuid,bigint) to service_role;
commit;
