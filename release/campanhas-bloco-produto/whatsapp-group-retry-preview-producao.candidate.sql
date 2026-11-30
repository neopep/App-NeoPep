-- Read-only retry eligibility, never inserts or updates the dispatch queue.
create function public.neo_campaign_wa_retry_preview_v1(p_batch uuid,p_destination text)
returns jsonb language plpgsql stable security definer set search_path to 'pg_catalog'
as $retry$
declare actor uuid:=auth.uid(); b neo_private.campaign_wa_rich_batches; failed neo_private.campaign_wa_rich_messages; conn uuid; jid text; tail_count integer; sent_prefix integer; plan jsonb; media jsonb;
begin
 if actor is null or neo_private.campaign_admin_allowed() is distinct from true
 or coalesce(auth.jwt()->>'iss','')<>'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1'
 then raise exception 'retry_admin_required' using errcode='42501';end if;
 if p_batch is null or coalesce(p_destination,'') !~ '^[a-f0-9-]{36}:[0-9-]{1,64}@g[.]us$' then raise exception 'retry_invalid_destination' using errcode='22023';end if;
 conn:=split_part(p_destination,':',1)::uuid;jid:=split_part(p_destination,':',2);
 select * into b from neo_private.campaign_wa_rich_batches where id=p_batch and owner_id=actor;
 if not found or not exists(select 1 from neo_private.campaign_central_publications p join neo_private.campaign_central_groups g on g.campaign_id=p.campaign_id where p.editor_id=b.editor_id and g.owner_id=actor)
 then raise exception 'retry_batch_unavailable' using errcode='42501';end if;
 if b.cancelled_at is not null or not neo_private.campaign_parent_enabled(b.editor_id,'whatsapp') then return jsonb_build_object('eligible',false,'reason','campaign_paused_or_cancelled');end if;
 if not neo_private.campaign_wa_official_allowed(actor,conn,jid) or not neo_private.campaign_wa_review_allows(b.id) then return jsonb_build_object('eligible',false,'reason','destination_or_review_unavailable');end if;
 select * into failed from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.connection_id=conn and m.group_jid=jid and m.state='refused' and m.blocked_reason in ('previous_421','video_conversion') and m.attempts=1
 and m.receipt_id is null and m.server_ack_at is null and m.delivery_ack_at is null and m.send_error_at is null
 and exists(select 1 from neo_private.campaign_wa_rich_audit a where a.message_id=m.id and a.event='refused' and a.receipt_present is false and a.device_id=m.device_id)
 order by m.sequence limit 1;
 if not found then return jsonb_build_object('eligible',false,'reason','no_proven_unsent_failure');end if;
 if exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.connection_id=conn and m.group_jid=jid
 and ((m.sequence<failed.sequence and (m.state<>'accepted' or m.send_error_at is not null or m.delivery_ack_at is null))
 or (m.sequence>failed.sequence and (m.state<>'cancelled' or m.attempts<>0 or m.receipt_id is not null or m.server_ack_at is not null or m.delivery_ack_at is not null or m.send_error_at is not null))))
 then return jsonb_build_object('eligible',false,'reason','ambiguous_or_incomplete_group');end if;
 if exists(select 1 from neo_private.campaign_product_wa_approvals where batch_id=b.id) and not neo_private.campaign_product_wa_recheck_v1(b.id) then return jsonb_build_object('eligible',false,'reason','gallery_approval_changed');end if;
 if not exists(select 1 from neo_private.campaign_product_wa_approvals where batch_id=b.id) and exists(select 1 from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.connection_id=conn and m.group_jid=jid and m.sequence>=failed.sequence and m.kind not in ('text','link','image','file'))
 then return jsonb_build_object('eligible',false,'reason','legacy_reference_requires_new_review');end if;
 select count(*) into sent_prefix from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.connection_id=conn and m.group_jid=jid and m.sequence<failed.sequence;
 select jsonb_agg(jsonb_build_object('id',m.id,'sequence',m.sequence,'kind',m.kind,'body',m.body,'media_bucket',m.media_bucket,'media_path',m.media_path,'original_mime',m.original_mime,'original_name',m.original_name,'media_identity',case when m.media_bucket is not null then neo_private.campaign_product_wa_media_identity_v1(m.media_bucket,m.media_path,coalesce(m.original_mime,'image/jpeg'),case when m.kind='file' then 52428800 else 1048576 end) end) order by m.sequence),count(*)
 into plan,tail_count from neo_private.campaign_wa_rich_messages m where m.batch_id=b.id and m.owner_id=actor and m.connection_id=conn and m.group_jid=jid and m.sequence>=failed.sequence;
 if tail_count not between 1 and 12 or exists(select 1 from jsonb_array_elements(plan) m where m->>'media_bucket' is not null and m->'media_identity'='null'::jsonb)
 then return jsonb_build_object('eligible',false,'reason','media_or_limit_invalid');end if;
 return jsonb_build_object('eligible',true,'dispatch_allowed',false,'reason','explicit_retry_contract_pending','batch_id',p_batch,'destination',p_destination,'retry_count',tail_count,'preserved_delivered_count',sent_prefix,'messages',plan,'fingerprint',encode(sha256(convert_to(jsonb_build_object('owner',actor,'batch',p_batch,'destination',p_destination,'messages',plan)::text,'UTF8')),'hex'));
end $retry$;
revoke all on function public.neo_campaign_wa_retry_preview_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.neo_campaign_wa_retry_preview_v1(uuid,text) to authenticated;
