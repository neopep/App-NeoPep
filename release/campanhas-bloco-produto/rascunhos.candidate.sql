begin;
set local lock_timeout = '5s';
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('neo-campaign-draft-art','neo-campaign-draft-art',false,1048576,array['image/jpeg']);
create policy campaign_draft_art_read on storage.objects for select to authenticated
 using(bucket_id='neo-campaign-draft-art' and split_part(name,'/',1)=auth.uid()::text
  and (select public.neo_campaign_image_allowed(name,true)));
create policy campaign_draft_art_upload on storage.objects for insert to authenticated
 with check(bucket_id='neo-campaign-draft-art' and split_part(name,'/',1)=auth.uid()::text
  and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.jpg$' and (select public.neo_campaign_image_allowed(name,true)));

-- Private revisions are deliberately absent from the legacy dispatch tables.
create table neo_private.campaign_product_revisions (
 editor_id uuid not null,
 revision integer not null check (revision > 0),
 request_id uuid not null unique,
 owner_id uuid not null references auth.users(id) on delete cascade,
 channel text not null check(channel in ('app','whatsapp')),
 draft jsonb not null,
 created_at timestamptz not null default now(),
 primary key(editor_id,revision)
);
alter table neo_private.campaign_product_revisions enable row level security;
revoke all on neo_private.campaign_product_revisions from public,anon,authenticated,service_role;
create index campaign_product_revisions_owner on neo_private.campaign_product_revisions(owner_id,editor_id,revision desc);

create function public.neo_campaign_product_revision_v1(p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 actor uuid := auth.uid();
 editor uuid;
 request_key uuid;
 previous neo_private.campaign_product_revisions;
 saved neo_private.campaign_product_revisions;
 payload jsonb;
 channel_name text;
 block jsonb;
 photo jsonb;
 allowed_gallery jsonb;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true then
  raise exception 'campaign_editor_owner_required' using errcode='42501';
 end if;
 if p_action='list' then
  return coalesce((select jsonb_agg(to_jsonb(row)) from (
   select editor_id,revision,channel,draft->>'title' as title,draft->>'planned_local' as planned_local,
    draft->>'timezone' as timezone,jsonb_array_length(draft->'groups') as destinations
   from (select distinct on(editor_id) * from neo_private.campaign_product_revisions
         where owner_id=actor order by editor_id,revision desc) latest
   order by created_at desc limit 100
  ) row),'[]'::jsonb);
 end if;
 editor := (p_data->>'editor_id')::uuid;
 if editor is null then raise exception 'campaign_editor_invalid_id' using errcode='22023'; end if;
 if p_action='load' then
  select * into saved from neo_private.campaign_product_revisions
  where editor_id=editor and owner_id=actor order by revision desc limit 1;
  if not found then return null; end if;
  return to_jsonb(saved)-'owner_id'-'request_id';
 end if;
 if p_action is distinct from 'save' then raise exception 'campaign_editor_invalid_action' using errcode='22023'; end if;

 request_key := (p_data->>'request_id')::uuid;
 payload := p_data->'draft';
 channel_name := p_data->>'channel';
 if request_key is null or channel_name is null or channel_name not in ('app','whatsapp')
  or jsonb_typeof(payload) is distinct from 'object' or octet_length(payload::text)>262144
  or coalesce(length(btrim(payload->>'title')),0) not between 1 and 120
  or jsonb_typeof(payload->'blocks') is distinct from 'array'
  or jsonb_typeof(payload->'groups') is distinct from 'array' then
  raise exception 'campaign_editor_invalid_draft' using errcode='22023';
 end if;
 if jsonb_array_length(payload->'blocks')>32 or jsonb_array_length(payload->'groups')>30
  or (channel_name='app' and jsonb_array_length(payload->'groups')<>0)
  or exists(select 1 from jsonb_array_elements(payload->'groups') g where jsonb_typeof(g)<>'string' or length(g#>>'{}')>200)
 then raise exception 'campaign_editor_invalid_draft' using errcode='22023'; end if;

 perform pg_advisory_xact_lock(hashtextextended('campaign-product:'||editor,0));
 select * into previous from neo_private.campaign_product_revisions where editor_id=editor order by revision desc limit 1;
 if found and (previous.owner_id<>actor or previous.channel<>channel_name) then
  raise exception 'campaign_editor_owner_required' using errcode='42501';
 end if;
 select * into saved from neo_private.campaign_product_revisions where request_id=request_key;
 if found then
  if row(saved.editor_id,saved.owner_id,saved.channel,saved.draft) is distinct from row(editor,actor,channel_name,payload) then
   raise exception 'campaign_editor_request_conflict' using errcode='23505';
  end if;
  return to_jsonb(saved)-'owner_id'-'request_id';
 end if;
 if coalesce(previous.revision,0) is distinct from (p_data->>'revision')::integer then
  raise exception 'campaign_editor_revision_changed' using errcode='40001';
 end if;

 for block in select * from jsonb_array_elements(payload->'blocks') loop
  if jsonb_typeof(block) is distinct from 'object' or coalesce(block->>'type','') not in ('product_draft','text','link','image','file','product','document','community')
   or coalesce(length(block->>'text'),0)>4000
   or block::text ~* '/storage/v1/object/(sign|authenticated)/|[?&](token|signature|apikey|x-amz-[^=]*)=' then
   raise exception 'campaign_editor_invalid_block' using errcode='22023';
  end if;
  if block->>'type'='product_draft' then
   if block->'product_version' is distinct from '1'::jsonb or jsonb_typeof(block->'product_media') is distinct from 'array' then
    raise exception 'campaign_editor_invalid_product' using errcode='22023';
   end if;
   allowed_gallery := public.neo_campaign_product_draft_v1('get',jsonb_build_object('id',block->>'ref'))->'gallery';
   if allowed_gallery is null or jsonb_array_length(block->'product_media')>12 then
    raise exception 'campaign_editor_invalid_product' using errcode='22023';
   end if;
   for photo in select * from jsonb_array_elements(block->'product_media') loop
    if photo->>'source'='gallery' and allowed_gallery ? coalesce(photo->>'path','') then continue; end if;
    if photo->>'source'='custom' and coalesce(photo->>'id','') ~ '^[a-f0-9-]{36}$'
      and photo->>'path'=actor::text||'/'||(photo->>'id')||'.jpg'
      and exists(select 1 from storage.objects o where o.bucket_id='neo-campaign-draft-art' and o.name=photo->>'path') then continue; end if;
    raise exception 'campaign_editor_invalid_media' using errcode='22023';
   end loop;
  end if;
 end loop;
 insert into neo_private.campaign_product_revisions(editor_id,revision,request_id,owner_id,channel,draft)
 values(editor,coalesce(previous.revision,0)+1,request_key,actor,channel_name,payload)
 returning * into saved;
 return to_jsonb(saved)-'owner_id'-'request_id';
end;
$$;
revoke all on function public.neo_campaign_product_revision_v1(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.neo_campaign_product_revision_v1(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
