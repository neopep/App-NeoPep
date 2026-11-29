-- Financeiro 01: independent release-report verification. Never changes orders or payment evidence.
create table neo_private.shop_release_check_v1(
 singleton boolean primary key default true check(singleton),enabled boolean not null default false,
 last_attempt timestamptz,last_result text,lease uuid,lease_until timestamptz,revision text,order_ids uuid[],
 report_count int not null default 0,matched_count int not null default 0
);
insert into neo_private.shop_release_check_v1(singleton) values(true);
alter table neo_private.shop_release_check_v1 enable row level security;
revoke all on neo_private.shop_release_check_v1 from public,anon,authenticated,service_role;
create function public.neo_shop_release_check_v1(p_action text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare c neo_private.shop_release_check_v1; rev text; rows jsonb; ids uuid[]; n int; m int; state text;
begin
 if not exists(select 1 from neo_private.shop_settings where singleton and payment_environment='production' and payments_ready) then return '{"status":"disabled"}';end if;
 select * into c from neo_private.shop_release_check_v1 where singleton for update;
 rev:=neo_private.shop_installment_revision_v1('production');
 if p_action='status' then
 return jsonb_build_object('enabled',c.enabled,'status',case when c.revision is distinct from rev then 'not_synced' else coalesce(c.last_result,'not_synced') end,'last_attempt',c.last_attempt,'reports',case when c.revision=rev then c.report_count else 0 end,'matched',case when c.revision=rev then c.matched_count else 0 end);
 elsif p_action='claim' then
 if not c.enabled or rev is null then return '{"status":"disabled"}';end if;
 if c.lease_until>now() then return '{"status":"busy"}';end if;
 if c.last_attempt>now()-interval '24 hours' and c.revision=rev then return '{"status":"cooldown"}';end if;
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'),array_agg(x.order_id) into rows,ids from (
 select o.order_id,s.payment_id::text payment_id,o.method,o.installments,o.gross_cents,o.net_cents,o.processing_cents,o.financing_cents
 from neo_private.shop_fee_observations_v1 o join neo_private.shop_orders s on s.id=o.order_id
 where o.environment='production' and o.account_revision=rev and o.observed_at>now()-interval '30 days'
 and s.environment='production' and s.status='paid' and s.cancellation_status='none' and s.payment_id::text ~ '^[0-9]{1,30}$'
 order by o.observed_at desc,o.order_id limit 10) x;
 update neo_private.shop_release_check_v1 set last_attempt=now(),last_result='running',lease=gen_random_uuid(),lease_until=now()+interval '4 minutes',revision=rev,order_ids=ids,report_count=0,matched_count=0 where singleton returning * into c;
 return jsonb_build_object('status','claimed','lease',c.lease,'evidence',rows);
 elsif p_action='finish' then
 if not c.enabled or c.lease is null or c.lease_until<=now() or c.revision is distinct from rev or c.lease::text is distinct from p_payload->>'lease' then raise exception 'release_lease';end if;
 state:=p_payload->>'status';n:=(p_payload->>'reports')::int;m:=(p_payload->>'matched')::int;
 if coalesce(state,'') not in ('matched','partial','no_evidence','no_reports','unavailable','rate_limited','report_columns') or n is null or n not between 0 and 1 or m is null or m<0 or m>coalesce(cardinality(c.order_ids),0) or (m>0 and n=0) then raise exception 'release_result';end if;
 update neo_private.shop_release_check_v1 set last_result=state,report_count=n,matched_count=m,lease=null,lease_until=null,order_ids=null where singleton;
 return jsonb_build_object('status',state,'reports',n,'matched',m);
 end if;
 raise exception 'release_action';
end $$;
revoke all on function public.neo_shop_release_check_v1(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.neo_shop_release_check_v1(text,jsonb) to service_role;
notify pgrst,'reload schema';
