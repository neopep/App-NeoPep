const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
test('push oficial usa o horário e deduplica por publicação e dispositivo',async()=>{
 const db=new PGlite();
 const migration=fs.readFileSync('release/campanhas-finalizacao-014/app-promotional-push.production.candidate.sql','utf8');
 const header=migration.slice(migration.indexOf('alter table'),migration.indexOf('CREATE OR REPLACE FUNCTION'));
 const claim=migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.neo_campaign_push_claim()'),migration.indexOf('create function public.neo_campaign_official_push_check_014'));
 try{
  await db.exec(`
   create schema neo_private;create role anon;create role authenticated;
   set request.jwt.claims='{"role":"service_role"}';
   create table neo_private.campaign_app_official_control(singleton bool,enabled bool);
   insert into neo_private.campaign_app_official_control values(true,true);
   create table neo_private.campaigns(id int,status text,push_requested bool,starts_at timestamptz,ends_at timestamptz,priority int,updated_at timestamptz);
   create table neo_private.campaign_app_official_batches(id int,editor_id uuid,publication_campaign_id int,cancelled_at timestamptz,starts_at timestamptz);
   create table neo_private.campaign_push_opt_in(user_id int);
   create table neo_private.push_devices(id int,user_id int,endpoint text,keys jsonb);
   create table public.neo_consents(user_id int,purpose text,version text,granted bool);
   create table public.neo_profiles(user_id int);
   create table neo_private.campaign_push_delivery(id int generated always as identity primary key,campaign_id int,device_id int,expires_at timestamptz,outcome text,attempts int default 0,lease_until timestamptz,unique(campaign_id,device_id));
   create function neo_private.campaign_matches(c neo_private.campaigns,u int,t timestamptz) returns bool language sql as $$
    select c.status='active' and c.starts_at<=t and coalesce(c.ends_at,'infinity')>t
   $$;
   insert into neo_private.campaign_push_opt_in values(1),(2);
   insert into neo_private.push_devices values(1,1,'fixture','{}'),(2,2,'fixture','{}');
   insert into public.neo_profiles values (1),(2);
   insert into public.neo_consents values (1,'terms','2026-11-v1',true),(2,'terms','2026-11-v1',false);
   insert into neo_private.campaigns values
     (1,'active',true,now(),null,1,now()),(2,'active',true,now()+interval '1 hour',null,1,now()),
     (3,'active',true,now(),null,1,now()),(4,'active',false,now(),null,1,now());
   insert into neo_private.campaign_app_official_batches values
    (1,'11111111-1111-4111-8111-111111111111',1,null,now()),
    (2,'22222222-2222-4222-8222-222222222222',2,null,now()+interval '1 hour'),
    (3,'33333333-3333-4333-8333-333333333333',3,now(),now()),
    (4,'44444444-4444-4444-8444-444444444444',4,null,now());
  `);
  await db.exec(header+claim);
  const take=async()=>(await db.query('select public.neo_campaign_push_claim() jobs')).rows[0].jobs;
  assert.deepEqual(await take(),[]);
  await db.exec('update neo_private.campaign_app_official_control set push_enabled_014=true');
  assert.equal((await take()).length,1);
  assert.deepEqual(await take(),[]);
  await db.exec(`
   update neo_private.campaign_push_delivery set outcome='sent';
   update neo_private.campaign_app_official_batches set cancelled_at=now() where id=1;
   insert into neo_private.campaigns values(5,'active',true,now(),null,1,now());
   insert into neo_private.campaign_app_official_batches values(5,'11111111-1111-4111-8111-111111111111',5,null,now());
   update neo_private.campaigns set starts_at=now() where id=2;
  `);
  assert.equal((await take()).length,1);
  const {rows}=await db.query('select campaign_id from neo_private.campaign_push_delivery order by campaign_id');
  assert.deepEqual(rows.map(r=>r.campaign_id),[1,2]);
  await db.exec(`set request.jwt.claims='{"role":"authenticated"}'`);
  await assert.rejects(take(),{code:'42501'});
 }finally{await db.close();}
});
