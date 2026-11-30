begin;
-- Install after admin-notices for this environment and after wa-deadline.
create function neo_private.campaign_wa_deadline_notices_01429()
returns void language sql security invoker set search_path=pg_catalog as $$
 insert into neo_private.campaign_admin_notices(owner_id,event_key,kind,title,body)
 select b.owner_id,'wa:'||g.campaign_id||':'||b.id||':deadline','group_failed',
  'Prazo de envio WhatsApp atingido',
  format('%s · publicação %s · WhatsApp · previsto %s. Ainda há mensagens pendentes. Revise o histórico antes de reagendar.',
   left(c.title,120),p.id,to_char(b.due_at at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI'))
 from neo_private.campaign_wa_rich_batches b
 join neo_private.campaign_central_publications p on p.editor_id=b.editor_id
 join neo_private.campaign_central_groups g on g.campaign_id=p.campaign_id and g.owner_id=b.owner_id
 join neo_private.campaigns c on c.id=g.campaign_id
 where b.cancelled_at is null and b.wait_minutes>0
 and exists(select 1 from neo_private.campaign_wa_rich_messages m
  where m.batch_id=b.id and m.state='waiting'
   and neo_private.campaign_wa_deadline_reached_01429(b.id,m.due_at))
 on conflict do nothing;
$$;
revoke all on function neo_private.campaign_wa_deadline_notices_01429() from public,anon,authenticated,service_role;
-- Use the existing preference filtering and publication deep-link format.
create function neo_private.campaign_wa_preparation_notices_01429()
returns void language sql security invoker set search_path=pg_catalog as $$
 insert into neo_private.campaign_admin_notices(owner_id,event_key,kind,title,body)
 select b.owner_id,'wa:'||g.campaign_id||':'||b.id||':'||s.state,
  case when s.state='connection_ready' then 'connect_recovered' else 'group_failed' end,
  case s.state when 'computer_offline' then 'Computador offline no envio WhatsApp'
   when 'authentication_required' then 'WhatsApp precisa de autenticação'
   when 'connection_delayed' then 'Envio WhatsApp atrasado'
   else 'Conexão restabelecida para envio WhatsApp' end,
  format('%s · publicação %s · WhatsApp · previsto %s.',
   left(c.title,120),p.id,to_char(b.due_at at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI'))
 from neo_private.campaign_wa_rich_batches b
 join neo_private.campaign_central_publications p on p.editor_id=b.editor_id
 join neo_private.campaign_central_groups g on g.campaign_id=p.campaign_id and g.owner_id=b.owner_id
 join neo_private.campaigns c on c.id=g.campaign_id
 cross join lateral (select neo_private.campaign_wa_preparation_state_01429(b.id) state) s
 where b.cancelled_at is null and b.due_at<=statement_timestamp()
 and b.due_at>=(select publication_notices_started_at from neo_private.campaign_admin_notice_control where singleton)
 and not neo_private.campaign_wa_deadline_reached_01429(b.id,b.due_at)
 and (s.state in ('computer_offline','authentication_required','connection_delayed')
  or (s.state='connection_ready' and exists(select 1 from neo_private.campaign_admin_notices n
   where n.owner_id=b.owner_id and n.event_key in (
    'wa:'||g.campaign_id||':'||b.id||':computer_offline',
    'wa:'||g.campaign_id||':'||b.id||':authentication_required',
    'wa:'||g.campaign_id||':'||b.id||':connection_delayed'))))
 on conflict do nothing;
 -- "Retomado" requires an actual dispatcher start after a recorded delay.
 insert into neo_private.campaign_admin_notices(owner_id,event_key,kind,title,body)
 select b.owner_id,'wa:'||g.campaign_id||':'||b.id||':dispatch_resumed','connect_recovered',
  'Envio WhatsApp retomado',
  format('%s · %s · WhatsApp · previsto %s. Processamento retomado; confira o resultado no histórico.',
   left(c.title,80),left(coalesce(v.draft->>'title',pv.draft->>'title','Publicação'),80),
   to_char(b.due_at at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI'))
 from neo_private.campaign_wa_rich_batches b
 join neo_private.campaign_central_publications p on p.editor_id=b.editor_id
 join neo_private.campaign_central_groups g on g.campaign_id=p.campaign_id and g.owner_id=b.owner_id
 join neo_private.campaigns c on c.id=g.campaign_id
 left join neo_private.campaign_editor_versions v on v.editor_id=b.editor_id and v.revision=b.revision and v.owner_id=b.owner_id and v.channel='whatsapp'
 left join neo_private.campaign_product_revisions pv on pv.editor_id=b.editor_id and pv.revision=b.revision and pv.owner_id=b.owner_id
 where b.cancelled_at is null
 and b.due_at>=(select publication_notices_started_at from neo_private.campaign_admin_notice_control where singleton)
 and exists(select 1 from neo_private.campaign_wa_rich_messages m
  join neo_private.campaign_wa_rich_audit a on a.message_id=m.id and a.event='started'
  join neo_private.campaign_admin_notices n on n.owner_id=b.owner_id and n.event_key in (
   'wa:'||g.campaign_id||':'||b.id||':computer_offline',
   'wa:'||g.campaign_id||':'||b.id||':authentication_required',
   'wa:'||g.campaign_id||':'||b.id||':connection_delayed')
  where m.batch_id=b.id and m.owner_id=b.owner_id and a.recorded_at>=n.created_at)
 on conflict do nothing;
$$;
revoke all on function neo_private.campaign_wa_preparation_notices_01429() from public,anon,authenticated,service_role;
commit;
