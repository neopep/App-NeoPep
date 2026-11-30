-- Only the already-authorized Teste WhatsApp owner, who is also an administrator.
-- Never adds customers, enables other accounts, or republishes previous campaigns.
lock table neo_private.campaign_test_accounts, neo_private.campaign_test_batches in share row exclusive mode;
do $guard$ begin
 if (select count(*) from neo_private.campaign_wa_test_config c join neo_private.admin_members a on a.user_id=c.owner_id where c.singleton and c.enabled)<>1
 or exists(select 1 from neo_private.campaign_test_batches b where b.cancelled_at is null and neo_private.campaign_test_end(b)>now())
 or exists(select 1 from neo_private.campaign_test_accounts where enabled)
 then raise exception 'app_test_scope_changed';end if;
end $guard$;
insert into neo_private.campaign_test_accounts(user_id,enabled)
select c.owner_id,true from neo_private.campaign_wa_test_config c join neo_private.admin_members a on a.user_id=c.owner_id where c.singleton and c.enabled
on conflict(user_id) do update set enabled=true;