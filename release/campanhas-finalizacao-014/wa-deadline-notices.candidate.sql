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
commit;
