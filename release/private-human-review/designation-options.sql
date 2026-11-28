-- Additive upgrade for a project with the private designation candidate installed.
begin;
create or replace function neo_review_private.designation(p_actor uuid,p_action text,p_target uuid,p_expected bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare old_id uuid; rev bigint;
begin
 if p_actor is null or not (exists(select 1 from neo_private.admin_members where user_id=p_actor)
 or exists(select 1 from neo_private.community_moderators where user_id=p_actor)) then
  raise exception 'Administrador obrigatório' using errcode='42501';
 end if;
 -- Same lock used by the existing administrator membership changes.
 perform pg_advisory_xact_lock(642917127);
 if not (exists(select 1 from neo_private.admin_members where user_id=p_actor)
 or exists(select 1 from neo_private.community_moderators where user_id=p_actor)) then
  raise exception 'Administrador obrigatório' using errcode='42501';
 end if;
 select user_id into old_id from neo_review_private.responsible where singleton for update;
 select coalesce(max(revision),0) into rev from neo_review_private.designations;
 if p_action='options' then
  return jsonb_build_object('reviewer_id',old_id,'revision',rev::text,'candidates',
   (select jsonb_agg(jsonb_build_object('id',user_id,'label',label) order by self desc,label,user_id)
    from (
     select u.id as user_id,u.id=p_actor as self,case when u.id=p_actor then 'Minha conta'
      else coalesce(nullif(left(btrim(to_jsonb(u)->'raw_user_meta_data'->>'full_name'),80),''),
       'Administrador '||left(u.id::text,8)) end as label
     from auth.users u
     join (select user_id from neo_private.admin_members union select user_id from neo_private.community_moderators) a
      on a.user_id=u.id
    ) admins));
 end if;
 if p_action='status' then
  return jsonb_build_object('reviewer_id',old_id,'revision',rev::text);
 end if;
 if p_action is distinct from 'set' or p_expected is distinct from rev then
  raise exception 'Consulte novamente o estado da designação' using errcode='22023';
 end if;
 if p_target is not null and not (exists(select 1 from neo_private.admin_members where user_id=p_target)
 or exists(select 1 from neo_private.community_moderators where user_id=p_target)) then
  raise exception 'O responsável deve ser administrador' using errcode='42501';
 end if;
 if old_id is distinct from p_target then
  if p_target is null then
   delete from neo_review_private.responsible where singleton;
  else
   insert into neo_review_private.responsible(singleton,user_id) values(true,p_target)
   on conflict(singleton) do update set user_id=excluded.user_id,assigned_at=clock_timestamp();
  end if;
  insert into neo_review_private.designations(actor,previous_reviewer,next_reviewer)
  values(p_actor,old_id,p_target) returning revision into rev;
 end if;
 return jsonb_build_object('reviewer_id',p_target,'revision',rev::text);
end $$;
commit;
