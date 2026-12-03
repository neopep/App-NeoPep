-- Apply after copy-rich, copy-source and the incremental App ticket delta.
begin;
alter table neo_private.connect_ai_environment add column retained_copy_enabled boolean not null default false;
create table neo_private.connect_ai_retained_copies (
 owner_id uuid not null, request_id uuid not null, connection_id uuid not null,
 fingerprint text not null, campaign_id uuid not null, channel text not null,
 plan jsonb not null, result jsonb, expires_at timestamptz not null,
 primary key(owner_id,request_id)
);
alter table neo_private.connect_ai_retained_copies enable row level security;
revoke all on neo_private.connect_ai_retained_copies from public,anon,authenticated;

create function public.neo_connect_ai_retained_copy_v1(p_connection uuid,p_phase text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 src uuid;
 request_key uuid;
 source_channel text;
 target_channel text;
 target uuid;
 expected jsonb;
 reservation neo_private.connect_ai_retained_copies;
 item record;
 v neo_private.campaign_editor_versions;
 t neo_private.connect_ai_media_tickets;
 block jsonb;
 adapted_blocks jsonb;
 last_position integer;
 previous_block jsonb;
 draft jsonb;
 blocks jsonb;
 revisions jsonb:='[]';
 media jsonb:='[]';
 plan jsonb:='[]';
 fingerprint text;
 publication uuid;
 ticket_id uuid;
 receipt jsonb;
 outcome jsonb;
 path text;
 source_title text;
 source_publication uuid;
 sequential_album boolean;
 fold_captions boolean;
 reference_gallery boolean;
 reference_cover boolean;
 adapted_galleries integer:=0;
 adapted_covers integer:=0;
 gallery_photos integer:=0;
 gallery_captions integer:=0;
 photo_count integer;
 caption_count integer;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or neo_private.campaign_admin_allowed() is distinct from true then raise exception 'copy_forbidden' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa'
  and retained_copy_enabled and copy_rich_enabled and drafts_enabled and media_enabled and app_drafts_enabled and app_read_enabled for share;
 if not found then raise exception 'copy_disabled' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
  where c.id=p_connection and c.owner_id=actor and c.revoked_at is null and c.expires_at>now() and s.expires_at>now()
  and c.scopes @> array['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts']::text[] for share of c,s;
 if not found then raise exception 'copy_forbidden' using errcode='42501';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or coalesce(p_phase,'') not in ('preview','reserve','finalize')
 then raise exception 'copy_invalid' using errcode='22023';end if;
 request_key:=(p_data->>'requestId')::uuid;
 if request_key is null then raise exception 'copy_invalid' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('retained-copy:'||actor::text||':'||request_key::text,0));
 select * into reservation from neo_private.connect_ai_retained_copies r where r.owner_id=actor and r.request_id=request_key for update;
 if found then
  if reservation.connection_id is distinct from p_connection or reservation.fingerprint is distinct from p_data->>'fingerprint'
  then raise exception 'copy_conflict' using errcode='23505';end if;
  if reservation.result is not null then
   return case when p_phase='reserve' then jsonb_build_object('ownerId',actor,'connectionId',p_connection,'requestId',request_key,
     'fingerprint',reservation.fingerprint,'result',reservation.result) else reservation.result end;
  end if;
  if reservation.expires_at<=clock_timestamp() then raise exception 'copy_expired' using errcode='55000';end if;
  if p_phase='reserve' then return reservation.plan->'public';end if;
 end if;
 if p_phase='finalize' then
  if reservation.request_id is null or jsonb_typeof(p_data->'receipts') is distinct from 'array' or
   jsonb_array_length(p_data->'receipts')<>jsonb_array_length(reservation.plan#>'{public,media}')
  then raise exception 'copy_receipts_required' using errcode='22023';end if;
  src:=(reservation.plan->>'sourceCampaign')::uuid;
  source_channel:=reservation.plan->>'sourceChannel';
  if source_channel='app' then
   perform 1 from neo_private.campaign_app_groups where campaign_id=src and owner_id=actor and deleted_at is null for update;
  elsif source_channel='whatsapp' then
   perform 1 from neo_private.campaign_central_groups where campaign_id=src and owner_id=actor and deleted_at is null for update;
  else
   raise exception 'copy_revision_changed' using errcode='40001';
  end if;
  if not found then raise exception 'copy_revision_changed' using errcode='40001';end if;
  select title into source_title from neo_private.campaigns where id=src for share;
  if not found or source_title is distinct from reservation.plan->>'sourceTitle' then
   raise exception 'copy_revision_changed' using errcode='40001';end if;
  target:=reservation.campaign_id;target_channel:=reservation.channel;
  perform 1 from neo_private.campaigns where id=target and status='draft' and not popup_enabled and not push_requested and not whatsapp_enabled for update;
  if not found then raise exception 'copy_native_parent_mismatch' using errcode='55000';end if;
  for item in select value from jsonb_array_elements(reservation.plan->'drafts') loop
   source_publication:=(item.value->>'sourcePublication')::uuid;
   if source_channel='app' then
    perform 1 from neo_private.campaign_app_publications where id=source_publication and campaign_id=src and deleted_at is null for share;
   else
    perform 1 from neo_private.campaign_central_publications where id=source_publication and campaign_id=src
     and editor_id=(item.value->>'sourceEditor')::uuid and deleted_at is null for share;
   end if;
   if not found then raise exception 'copy_revision_changed' using errcode='40001';end if;
   perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||(item.value->>'sourceEditor'),0));
   select * into v from neo_private.campaign_editor_versions where editor_id=(item.value->>'sourceEditor')::uuid
    and owner_id=actor and source_id=src and channel=source_channel order by revision desc limit 1;
   if v.revision::text is distinct from item.value->>'sourceRevision' or sha256(convert_to(v.draft::text,'UTF8'))
    is distinct from decode(item.value->>'sourceHash','hex') then raise exception 'copy_revision_changed' using errcode='40001';end if;
   draft:=item.value->'draft';publication:=(item.value->>'publication')::uuid;blocks:='[]';
   for block in select value from jsonb_array_elements(draft->'blocks') loop
    if block ? 'copy_ticket' then
     ticket_id:=(block->>'copy_ticket')::uuid;
     select e into receipt from jsonb_array_elements(p_data->'receipts') e where e->>'ticketId'=ticket_id::text;
     select * into t from neo_private.connect_ai_media_tickets where id=ticket_id and owner_id=actor and connection_id=p_connection
      and campaign_id=target and publication_id=publication and channel=target_channel and revision=0 and state='stored'
      and block_id=(block->>'id')::uuid and expires_at>clock_timestamp() for share;
     if not found or t.sha256 is distinct from receipt->>'sha256' or t.storage_version is distinct from receipt->>'version'
      or t.sha256 is distinct from block->>'copy_sha256' or t.mime is distinct from block->>'copy_mime'
      or t.size_bytes::text is distinct from block->>'copy_size'
     then raise exception 'copy_media_unverified' using errcode='55000';end if;
     path:=actor::text||'/'||t.id::text||case t.mime when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' when 'video/mp4' then '.mp4' end;
     block:=(block-array['copy_ticket','copy_sha256','copy_mime','copy_size'])||jsonb_build_object('media_path',path);
    end if;
    blocks:=blocks||jsonb_build_array(block);
   end loop;
   perform neo_private.connect_ai_validate_rich_blocks(actor,blocks);
   draft:=jsonb_set(draft,'{blocks}',blocks);
   perform public.neo_campaign_central_v1(case target_channel when 'app' then 'app_save' else 'save' end,
    jsonb_build_object('campaign_id',target,'publication_id',publication,'request_id',publication,'revision',0,'draft',draft));
   if not exists(select 1 from neo_private.campaign_editor_versions e where e.owner_id=actor and e.channel=target_channel
    and e.source_id=target and e.request_id=publication and e.revision=1 and e.draft->'blocks'=blocks
    and not exists(select 1 from neo_private.campaign_dispatch_batch b where b.editor_id=e.editor_id)
    and not exists(select 1 from neo_private.campaign_wa_rich_batches b where b.editor_id=e.editor_id)
    and not exists(select 1 from neo_private.campaign_app_official_batches b where b.editor_id=e.editor_id))
   then raise exception 'copy_native_save_mismatch' using errcode='55000';end if;
  end loop;
  outcome:=jsonb_build_object('campaign_id',target,'channel',target_channel,'publications',jsonb_array_length(reservation.plan->'drafts'));
  update neo_private.connect_ai_retained_copies r set result=outcome where r.owner_id=actor and r.request_id=request_key;
  return outcome;
 end if;
 src:=(p_data->>'campaignId')::uuid;source_channel:=p_data->>'channel';expected:=p_data->'revisions';
 if coalesce(source_channel,'') not in ('app','whatsapp') or src is null or jsonb_typeof(expected) is distinct from 'object'
 or octet_length(expected::text)>6000 then raise exception 'copy_invalid' using errcode='22023';end if;
 sequential_album:=p_data->'sequentialAlbum' is not distinct from 'true'::jsonb;
 fold_captions:=p_data->'foldCaptions' is not distinct from 'true'::jsonb;
 reference_gallery:=p_data->'referenceGallery' is not distinct from 'true'::jsonb;
 reference_cover:=p_data->'referenceLibraryCover' is not distinct from 'true'::jsonb;
 target_channel:=case source_channel when 'app' then 'whatsapp' else 'app' end;
 if source_channel='app' then
  perform 1 from neo_private.campaign_app_groups where campaign_id=src and owner_id=actor and deleted_at is null for update;
 else
  perform 1 from neo_private.campaign_central_groups where campaign_id=src and owner_id=actor and deleted_at is null for update;
 end if;
 if not found then raise exception 'copy_forbidden' using errcode='42501';end if;
 select title into source_title from neo_private.campaigns where id=src for share;
 if not found or source_title is null then raise exception 'copy_forbidden' using errcode='42501';end if;
 for item in
  select p.id,p.editor_id,p.created_at from neo_private.campaign_central_publications p where source_channel='whatsapp' and p.campaign_id=src and p.deleted_at is null
  union all select p.id,p.id,p.created_at from neo_private.campaign_app_publications p where source_channel='app' and p.campaign_id=src and p.deleted_at is null
  order by 3,1
 loop
  perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||item.editor_id::text,0));
  select * into v from neo_private.campaign_editor_versions where owner_id=actor and editor_id=item.editor_id and source_id=src and channel=source_channel order by revision desc limit 1;
  if not found or expected->>item.id::text is distinct from v.revision::text then raise exception 'copy_revision_changed' using errcode='40001';end if;
  revisions:=revisions||jsonb_build_array(jsonb_build_object('id',item.id,'revision',v.revision,'hash',encode(sha256(convert_to(v.draft::text,'UTF8')),'hex')));
  draft:=jsonb_build_object('title',v.draft->>'title','audience','all','groups','[]'::jsonb,'planned_local','','timezone','America/Sao_Paulo','blocks',v.draft->'blocks');
  blocks:=draft->'blocks';
  select count(*)::integer,count(*) filter(where nullif(btrim(photo->>'caption'),'') is not null)::integer
   into photo_count,caption_count
   from jsonb_array_elements(blocks) b
   cross join lateral jsonb_array_elements(
    case when b->>'type'='product_draft' and jsonb_typeof(b->'product_media')='array'
     then b->'product_media' else '[]'::jsonb end
   ) photo;
  gallery_photos:=gallery_photos+photo_count;
  gallery_captions:=gallery_captions+caption_count;
  if exists(select 1 from jsonb_array_elements(blocks) b where b ? 'album_id') and not sequential_album
   then raise exception 'copy_album_approval_required' using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(blocks) b where b->>'id' ~ '^(01432001|01432002)-') then
   if not fold_captions or to_regprocedure('neo_private.campaign_caption_attach_01432(jsonb)') is null
   then raise exception 'copy_caption_unavailable' using errcode='22023';end if;
   -- A general caption attached to a gallery would otherwise disappear
   -- when the gallery is reduced to an authorized product reference.
   if reference_gallery then
    perform neo_private.campaign_caption_attach_01432(blocks);
   end if;
   adapted_blocks:='[]';
   for block in select value from jsonb_array_elements(blocks) loop
    last_position:=jsonb_array_length(adapted_blocks)-1;
    previous_block:=adapted_blocks->last_position;
    if reference_gallery and last_position>=0 and previous_block->>'type'='product_draft'
     and block->>'type'='text' and block->>'id' ~ '^(01432001|01432002)-' then
     adapted_blocks:=jsonb_set(adapted_blocks,array[last_position::text,'text'],
      to_jsonb(concat_ws(E'\n\n',nullif(btrim(previous_block->>'text'),''),nullif(btrim(block->>'text'),''))),true);
    else
     adapted_blocks:=adapted_blocks||jsonb_build_array(block);
    end if;
   end loop;
   blocks:=neo_private.campaign_caption_attach_01432(adapted_blocks);
  end if;
  if exists(select 1 from jsonb_array_elements(blocks) b where b->>'type'='product_draft') and not reference_gallery
  then raise exception 'copy_gallery_approval_required' using errcode='22023';end if;
  if exists(select 1 from jsonb_array_elements(blocks) b where b->>'type'='document' and b ? 'media_path') and not reference_cover
  then raise exception 'copy_library_cover_approval_required' using errcode='22023';end if;
  adapted_galleries:=adapted_galleries+(select count(*)::integer from jsonb_array_elements(blocks) b where b->>'type'='product_draft');
  adapted_covers:=adapted_covers+(select count(*)::integer from jsonb_array_elements(blocks) b where b->>'type'='document' and b ? 'media_path');
  select jsonb_agg(case when e->>'type'='product_draft' then jsonb_build_object('id',e->'id','type','product','ref',e->'ref','text',e->'text')
     when e->>'type'='document' and e ? 'media_path' then jsonb_build_object('id',e->'id','type','document','ref',e->'ref','text',e->'text')
     else e end order by ordinal) into blocks from jsonb_array_elements(blocks) with ordinality as x(e,ordinal);
  if target_channel='app' and jsonb_array_length(blocks)>12 then
   raise exception 'copy_app_block_limit' using errcode='22023';end if;
  perform neo_private.connect_ai_validate_rich_blocks(actor,blocks);
  publication:=gen_random_uuid();draft:=jsonb_set(draft,'{blocks}','[]');
  for block in select value from jsonb_array_elements(blocks) loop
   block:=block-'album_id';
   if block->>'type' in ('image','file') then
    select * into t from neo_private.connect_ai_media_tickets where owner_id=actor and campaign_id=src and publication_id=item.id
     and block_id=(block->>'id')::uuid and state='stored' and block->>'media_path'=actor::text||'/'||id::text||
      case mime when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' when 'video/mp4' then '.mp4' end for share;
    if not found then raise exception 'copy_media_unverified' using errcode='55000';end if;
    ticket_id:=gen_random_uuid();
    media:=media||jsonb_build_array(jsonb_build_object('sourceTicketId',t.id,
     'source',jsonb_build_object('channel',source_channel,'campaignId',src,'publicationId',item.id,'blockId',t.block_id,'revision',v.revision),
     'destination',jsonb_build_object('channel',target_channel,'publicationId',publication,'blockId',t.block_id,'requestId',ticket_id,'revision',0)));
    revisions:=revisions||jsonb_build_array(jsonb_build_object('ticket',t.id,'digest',t.sha256,'version',t.storage_version));
    block:=(block-'media_path')||jsonb_build_object('copy_ticket',ticket_id,'copy_sha256',t.sha256,'copy_size',t.size_bytes,'copy_mime',t.mime);
   end if;
   draft:=jsonb_set(draft,'{blocks}',(draft->'blocks')||jsonb_build_array(block));
  end loop;
  plan:=plan||jsonb_build_array(jsonb_build_object('publication',publication,'sourceEditor',item.editor_id,'sourcePublication',item.id,
    'sourceRevision',v.revision,'sourceHash',encode(sha256(convert_to(v.draft::text,'UTF8')),'hex'),'draft',draft));
 end loop;
 if jsonb_array_length(plan)=0 or jsonb_array_length(plan)>60 or jsonb_array_length(media)>120
  or jsonb_array_length(plan)<>(select count(*) from jsonb_object_keys(expected))
 then raise exception 'copy_invalid_size' using errcode='22023';end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_array(actor,p_connection,request_key,src,source_channel,source_title,sequential_album,fold_captions,reference_gallery,reference_cover,revisions)::text,'UTF8')),'hex');
 if p_phase='preview' then return jsonb_build_object('fingerprint',fingerprint,'publications',jsonb_array_length(plan),
   'media',jsonb_array_length(media),'sequentialAlbum',sequential_album,'foldCaptions',fold_captions,'referenceGallery',reference_gallery,'referenceLibraryCover',reference_cover,'adaptedGalleries',adapted_galleries,'adaptedLibraryCovers',adapted_covers,
   'omittedGalleryPhotos',gallery_photos,'omittedGalleryCaptions',gallery_captions,
   'galleryAdaptation','A referência ao produto mantém o texto e a autorização nativa. Fotos, artes e legendas individuais da galeria ficam na origem.',
   'coverAdaptation','A referência à Biblioteca mantém a legenda e o acesso autorizado. A capa anexada fica na origem.');end if;
 if fingerprint is distinct from p_data->>'fingerprint' or p_data->'confirmed' is distinct from 'true'::jsonb
 then raise exception 'copy_approval_required' using errcode='42501';end if;
 outcome:=public.neo_campaign_central_v1(case target_channel when 'app' then 'app_create' else 'create' end,
  jsonb_build_object('title',source_title,'request_id',gen_random_uuid()));
 target:=(outcome->>'campaign_id')::uuid;
 if not exists(select 1 from neo_private.campaigns where id=target and status='draft' and not popup_enabled and not push_requested and not whatsapp_enabled)
 then raise exception 'copy_native_parent_mismatch' using errcode='55000';end if;
 select coalesce(jsonb_agg(jsonb_set(e,'{destination,campaignId}',to_jsonb(target)) order by ordinal),'[]') into media
  from jsonb_array_elements(media) with ordinality as m(e,ordinal);
 outcome:=jsonb_build_object('ownerId',actor,'connectionId',p_connection,'requestId',request_key,'fingerprint',fingerprint,'media',media);
 insert into neo_private.connect_ai_retained_copies values(actor,request_key,p_connection,fingerprint,target,target_channel,
  jsonb_build_object('public',outcome,'drafts',plan,'sourceCampaign',src,'sourceChannel',source_channel,'sourceTitle',source_title),null,clock_timestamp()+interval '30 minutes');
 return outcome;
end $$;
revoke all on function public.neo_connect_ai_retained_copy_v1(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.neo_connect_ai_retained_copy_v1(uuid,text,jsonb) to authenticated;
create function neo_private.connect_ai_retained_copy_orphans_v1(p_owner uuid,p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare reservation neo_private.connect_ai_retained_copies; candidates jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('retained-copy:'||p_owner::text||':'||p_request::text,0));
 select * into reservation from neo_private.connect_ai_retained_copies
 where owner_id=p_owner and request_id=p_request for update;
 if not found or reservation.result is not null or reservation.expires_at>clock_timestamp()
 then return '[]';end if;
 select coalesce(jsonb_agg(jsonb_build_object('ticketId',t.id,'bucket',o.bucket_id,'version',o.version)), '[]')
 into candidates
 from jsonb_array_elements(reservation.plan#>'{public,media}') e
 join neo_private.connect_ai_media_tickets t on t.id=(e#>>'{destination,requestId}')::uuid
  and t.owner_id=p_owner and t.connection_id=reservation.connection_id and t.state='stored'
  and t.campaign_id=reservation.campaign_id and t.expires_at<clock_timestamp()
 join storage.objects o on o.version::text=t.storage_version
  and o.bucket_id=case t.mime when 'image/jpeg' then 'neo-campaign-images' else 'neo-campaign-originals' end
  and o.name=p_owner::text||'/'||t.id::text||case t.mime when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' when 'video/mp4' then '.mp4' end
 where not exists(select 1 from neo_private.campaign_editor_versions v where strpos(v.draft::text,o.name)>0)
  and not exists(select 1 from neo_private.campaigns c where strpos(to_jsonb(c)::text,o.name)>0)
  and not exists(select 1 from neo_private.campaign_dispatch_batch b where strpos(to_jsonb(b)::text,o.name)>0)
  and not exists(select 1 from neo_private.campaign_wa_rich_batches b where strpos(to_jsonb(b)::text,o.name)>0)
  and not exists(select 1 from neo_private.campaign_wa_rich_messages b where strpos(to_jsonb(b)::text,o.name)>0)
  and not exists(select 1 from neo_private.campaign_product_revisions b where strpos(to_jsonb(b)::text,o.name)>0)
  and not exists(select 1 from neo_private.campaign_app_official_batches b where strpos(to_jsonb(b)::text,o.name)>0)
  and not exists(select 1 from neo_private.connect_ai_retained_copies r where r.owner_id=p_owner
   and r.request_id<>p_request and (r.expires_at>clock_timestamp() or r.result is not null)
   and strpos(r.plan::text,t.id::text)>0);
 return candidates;
end $$;
revoke all on function neo_private.connect_ai_retained_copy_orphans_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function neo_private.connect_ai_retained_copy_orphans_v1(uuid,uuid) to neo_connect_ai_broker;
commit;
