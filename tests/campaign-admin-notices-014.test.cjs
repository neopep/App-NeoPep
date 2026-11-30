const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
test('avisos consolidados na infraestrutura existente, sem duplicar por mensagem',async()=>{
 const db=new PGlite();
 const read=name=>fs.readFileSync('release/campanhas-finalizacao-014/'+name,'utf8');
 const apply=read('admin-notices.teste.candidate.sql');
 try{
  await db.exec(`
  create schema auth;create schema neo_private;create role anon;create role authenticated;
  create function auth.uid() returns uuid language sql as $$select '00000000-0000-4000-8000-000000000001'::uuid$$;
  create function auth.jwt() returns jsonb language sql as $$select '{"iss":"https://qnuluspqfazdppciermw.supabase.co/auth/v1"}'::jsonb$$;
  create table auth.users(id uuid primary key);
  insert into auth.users values(auth.uid());
  create table neo_private.admin_members(user_id uuid);
  insert into neo_private.admin_members values(auth.uid());
  create function neo_private.campaign_admin_allowed() returns boolean language sql as $$select true$$;
  create table neo_private.campaign_admin_notice_control(singleton bool,started_at timestamptz,push_enabled bool);
  insert into neo_private.campaign_admin_notice_control values(true,now(),false);
  create table neo_private.campaign_admin_notice_state(owner_id uuid,connection_id uuid,is_ready bool,transition int default 0);
  create table neo_private.connect_config(paused bool);
  insert into neo_private.connect_config values(true);
  create table neo_private.connect_wa_reconnect_requests(owner_id uuid,id uuid,command text,created_at timestamptz,expires_at timestamptz,state text);
  create table neo_private.campaign_admin_notices(id uuid default gen_random_uuid(),owner_id uuid,event_key text,kind text,title text,body text,created_at timestamptz default now(),read_at timestamptz,unique(owner_id,event_key));
  create table neo_private.campaign_test_config(enabled bool);
  insert into neo_private.campaign_test_config values(true);
  create table neo_private.campaign_test_batches(id int,owner_id uuid,editor_id int,revision int,starts_at timestamptz,created_at timestamptz,cancelled_at timestamptz,intent jsonb);
  create function neo_private.campaign_test_end(b neo_private.campaign_test_batches) returns timestamptz language sql as $$select now()+interval '1 day'$$;
  create table neo_private.campaign_test_accounts(user_id uuid,enabled bool);
  create table neo_private.campaign_test_recipients(batch_id int,user_id uuid);
  create table neo_private.campaign_app_publications(id int,campaign_id int,deleted_at timestamptz);
  create table neo_private.campaign_app_groups(campaign_id int,owner_id uuid,deleted_at timestamptz,archived_at timestamptz,paused_at timestamptz);
  create table neo_private.campaigns(id int,title text);
  create table neo_private.campaign_editor_versions(editor_id int,revision int,owner_id uuid,channel text,draft jsonb);
  create table neo_private.campaign_product_revisions(editor_id int,revision int,owner_id uuid,draft jsonb);
  create table neo_private.campaign_wa_rich_batches(id int,editor_id int,owner_id uuid,revision int,due_at timestamptz,created_at timestamptz,cancelled_at timestamptz);
  create table neo_private.campaign_wa_rich_messages(batch_id int,owner_id uuid,connection_id int,group_jid text,state text,send_error_at timestamptz,delivery_ack_at timestamptz);
  create table neo_private.campaign_central_publications(id int,editor_id int,campaign_id int);
  create table neo_private.campaign_central_groups(campaign_id int,owner_id uuid);
  create table neo_private.campaign_wa_group_retries(batch_id int,owner_id uuid);
  create table neo_private.campaign_central_events(publication_id int,revision int,actor_id uuid,recorded_at timestamptz,event text);
  `);
  const rollback=read('admin-notices.teste.rollback.sql');
  await db.exec(rollback.slice(rollback.indexOf('CREATE OR REPLACE'),rollback.indexOf('drop function public.neo_campaign_admin_notice_preferences')));
  await db.exec(apply);
  await db.exec(`
  insert into neo_private.campaigns values(1,'Campanha fictícia');
  insert into neo_private.campaign_app_groups values(1,auth.uid(),null,null,null);
  insert into neo_private.campaign_app_publications values(1,1,null);
  insert into neo_private.campaign_editor_versions values(1,1,auth.uid(),'app','{"title":"App fictício"}'),(1,1,auth.uid(),'whatsapp','{"title":"WhatsApp fictício"}');
  insert into neo_private.campaign_test_batches values
   (1,auth.uid(),1,1,now(),now(),'2026-01-01','{}'),
   (2,auth.uid(),1,1,now(),now(),null,'{}'),
   (3,auth.uid(),1,1,now()+interval '2 days',now(),null,'{"local_time":"future"}'),
   (4,auth.uid(),1,1,now(),now(),null,'{"local_time":"scheduled"}'),
   (5,auth.uid(),1,1,now()-interval '1 year',now()-interval '1 year',null,'{}');
  insert into neo_private.campaign_central_groups values(1,auth.uid());
  insert into neo_private.campaign_central_publications values(1,1,1);
  insert into neo_private.campaign_wa_rich_batches values (10,1,auth.uid(),1,now(),now(),null),
   (11,1,auth.uid(),1,now(),now(),null),(12,1,auth.uid(),1,now(),now(),now());
  insert into neo_private.campaign_wa_group_retries values(11,auth.uid());
  insert into neo_private.campaign_wa_rich_messages values
   (10,auth.uid(),1,'a','accepted',null,null),(10,auth.uid(),1,'a','accepted',null,null),
   (10,auth.uid(),1,'b','refused',null,null),(11,auth.uid(),1,'a','accepted',null,null);
  select neo_private.campaign_admin_notice_sweep(auth.uid());
  select neo_private.campaign_admin_notice_sweep(auth.uid());
  `);
  const {rows}=await db.query('select event_key,title,body from neo_private.campaign_admin_notices order by event_key');
  assert.deepEqual(rows.map(row=>row.event_key),['app:1:2','app:1:4','wa:1:10','wa:1:11']);
  assert.match(rows[1].body,/Agendada/);
  assert.match(rows[2].title,/falha parcial/);
  assert.match(rows[2].body,/2 grupo\(s\), 1 aceito\(s\)/);
  assert.match(rows[3].title,/Reenvio/);
  await db.exec(`select public.neo_campaign_admin_notice_preferences_014('{"preferences":{"whatsapp":false}}')`);
  const prefs=await db.query("select neo_private.campaign_notice_push_allowed_014(auth.uid(),'wa:1:10','group_failed') allowed");
  assert.equal(prefs.rows[0].allowed,false);
  await db.exec(rollback);
  assert.equal((await db.query('select count(*) n from neo_private.campaign_admin_notices')).rows[0].n,4);
 }finally{await db.close();}
});
