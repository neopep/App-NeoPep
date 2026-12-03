-- Private source snapshot for retained copy. Apply after rich-assets and ticket
-- contracts. Source validation follows the saved revision, not its upload revision.
begin;
create function public.neo_connect_ai_copy_source_v1(p_connection uuid,p_campaign uuid,p_publication uuid,
 p_channel text,p_revision integer,p_block uuid,p_ticket uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
 actor uuid:=auth.uid();
 editor uuid;
 draft neo_private.campaign_editor_versions;
 t neo_private.connect_ai_media_tickets;
 block jsonb;
begin
 if actor is null or auth.jwt()->>'iss' is distinct from 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 or neo_private.campaign_admin_allowed() is distinct from true
 or p_channel not in ('app','whatsapp') then
  raise exception 'copy_source_unavailable' using errcode='42501';
 end if;
 perform 1 from neo_private.connect_ai_environment where project_ref='cpslafpzjtbpmoxxysaa'
  and copy_rich_enabled and media_enabled and app_drafts_enabled and drafts_enabled for share;
 if not found then raise exception 'copy_source_unavailable' using errcode='42501';end if;
 perform 1 from neo_private.connect_ai_connections c join neo_private.connect_ai_sessions s on s.connection_id=c.id
 where c.id=p_connection and c.owner_id=actor and c.revoked_at is null and c.expires_at>now() and s.expires_at>now()
 and c.scopes @> array['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts']::text[] for share of c,s;
 if not found then raise exception 'copy_source_unavailable' using errcode='42501';end if;
 if p_channel='app' then
  select p.id into editor from neo_private.campaign_app_publications p
   join neo_private.campaign_app_groups g on g.campaign_id=p.campaign_id
   where p.id=p_publication and p.campaign_id=p_campaign and g.owner_id=actor and p.deleted_at is null and g.deleted_at is null;
 else
  select p.editor_id into editor from neo_private.campaign_central_publications p
   join neo_private.campaign_central_groups g on g.campaign_id=p.campaign_id
   where p.id=p_publication and p.campaign_id=p_campaign and g.owner_id=actor and p.deleted_at is null and g.deleted_at is null;
 end if;
 if editor is null then raise exception 'copy_source_unavailable' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('campaign-editor:'||editor::text,0));
 select * into draft from neo_private.campaign_editor_versions where editor_id=editor and owner_id=actor
  and source_id=p_campaign and channel=p_channel order by revision desc limit 1;
 if draft.revision is distinct from p_revision then raise exception 'copy_source_revision_changed' using errcode='40001';end if;
 select b into block from jsonb_array_elements(draft.draft->'blocks') b where b->>'id'=p_block::text and b->>'type' in ('image','file');
 if block is null then raise exception 'copy_source_unavailable' using errcode='42501';end if;
 select * into t from neo_private.connect_ai_media_tickets
 where id=p_ticket and owner_id=actor and channel=p_channel and state='stored' and block_id=p_block
  and campaign_id=p_campaign and publication_id=p_publication
  and block->>'media_path'=actor::text||'/'||id::text||case mime
    when 'image/jpeg' then '.jpg' when 'application/pdf' then '.pdf' when 'video/mp4' then '.mp4' end
 for share;
 if not found then raise exception 'copy_source_unavailable' using errcode='42501';end if;
 perform neo_private.connect_ai_validate_rich_blocks(actor,jsonb_build_array(block));
 return jsonb_build_object('ticketId',t.id,'uploadRevision',t.revision,'revision',draft.revision,
  'mime',t.mime,'size',t.size_bytes,'name',t.filename,'sha256',t.sha256,'storageVersion',t.storage_version);
end $$;
revoke all on function public.neo_connect_ai_copy_source_v1(uuid,uuid,uuid,text,integer,uuid,uuid) from public,anon,authenticated;
grant execute on function public.neo_connect_ai_copy_source_v1(uuid,uuid,uuid,text,integer,uuid,uuid) to authenticated;
commit;
