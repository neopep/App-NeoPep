-- Atomic replacement of a pending private App schedule, Teste only.
begin;
set local lock_timeout='5s';
do $migration$
declare
 admin_def text:=pg_get_functiondef('public.neo_campaign_test_admin_v1(text,jsonb)'::regprocedure);
 check_def text:=pg_get_functiondef('public.neo_campaign_product_publication_check_v1(uuid,integer)'::regprocedure);
begin
 if md5(admin_def)<>'6497c8cb3a3c006cdc8132d6a5c17d55' or md5(check_def)<>'749ab0e3bad7bfc6d2db65ec65461e3c' then
  raise exception 'campaign_contract_changed';end if;
 admin_def:=replace(admin_def,'private_format boolean:=false;',
 'private_format boolean:=false; replaces uuid; replaced neo_private.campaign_test_batches%rowtype;');
 admin_def:=replace(admin_def,$old$select b.id,b.title,b.starts_at,b.cancelled_at,$old$,$new$select b.id,b.title,b.starts_at,b.cancelled_at,b.revision,
    exists(select 1 from neo_private.campaign_product_revisions v where v.editor_id=b.editor_id and v.revision=b.revision and v.owner_id=b.owner_id) as private_format,$new$);
 admin_def:=replace(admin_def,$old$'destination_count','audience_key'])$old$,$new$'destination_count','audience_key','replaces_batch'])$new$);
 admin_def:=replace(admin_def,$old$   or not neo_private.campaign_parent_enabled(editor,'app')$old$,$new$   or not neo_private.campaign_parent_enabled(editor,'app')
   or exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
      where p.id=editor and g.owner_id is distinct from actor)$new$);
 admin_def:=replace(admin_def,$old$  rendered_blocks:=neo_private.campaign_product_app_blocks(actor,version.draft->'blocks');
 else$old$,$new$  rendered_blocks:=neo_private.campaign_product_app_blocks(actor,version.draft->'blocks');
  replaces:=(p_data->>'replaces_batch')::uuid;
  if replaces is not null then
   select * into replaced from neo_private.campaign_test_batches b where b.id=replaces and b.owner_id=actor and b.editor_id=editor for update;
   if not found or replaced.cancelled_at is not null or replaced.starts_at<=clock_timestamp()
    or replaced.revision>=revision_number or p_data->>'local_time' is null
    or not exists(select 1 from neo_private.campaign_product_revisions r where r.editor_id=editor and r.revision=replaced.revision and r.owner_id=actor)
   then raise exception 'campaign_schedule_replace_unavailable' using errcode='40001';end if;
   update neo_private.campaign_test_batches set cancelled_at=now() where id=replaced.id;
  end if;
  if exists(select 1 from neo_private.campaign_test_batches b where b.editor_id=editor and b.cancelled_at is null and b.starts_at>clock_timestamp())
  then raise exception 'campaign_pending_schedule_exists' using errcode='55000';end if;
 else
  if p_data ? 'replaces_batch' then raise exception 'campaign_schedule_replace_private_only' using errcode='22023';end if;$new$);
 admin_def:=replace(admin_def,$old$ if start_time<now()-interval '1 minute' or start_time>now()+interval '90 days' then$old$,$new$ if start_time<now()-interval '1 minute' or start_time>now()+interval '90 days'
   or (private_format and p_data->>'local_time' is not null and start_time<=clock_timestamp()) then$new$);
 check_def:=replace(check_def,$old$  and neo_private.campaign_parent_enabled(saved.editor_id,'app') then$old$,$new$  and neo_private.campaign_parent_enabled(saved.editor_id,'app')
  and not exists(select 1 from neo_private.campaign_app_publications p join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
      where p.id=saved.editor_id and g.owner_id is distinct from actor) then$new$);
 if strpos(admin_def,'campaign_pending_schedule_exists')=0 or strpos(admin_def,'p_data->>''replaces_batch''')=0
   or strpos(admin_def,'private_format,')=0 and strpos(admin_def,'as private_format')=0
   or strpos(check_def,'g.owner_id is distinct from actor')=0 then raise exception 'campaign_contract_patch_failed';end if;
 execute admin_def;execute check_def;
end
$migration$;
notify pgrst,'reload schema';
commit;
