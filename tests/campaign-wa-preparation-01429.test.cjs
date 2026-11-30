const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');

for(const environment of ['production','teste'])test(environment+' prepares eligible connections without changing dispatch state',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create schema neo_private;
   create role anon; create role authenticated; create role service_role;
   set search_path=neo_private,public;
   create table connect_devices(id text,owner_id text,state text,version text,last_seen timestamptz);
   create table connect_wa_connections(id text,owner_id text,device_id text,status text);
   create table campaign_wa_official_config(singleton bool,enabled bool,schedule_enabled bool,owner_id text,connection_id text,group_jid text);
   create table campaign_wa_rich_batches(id text,owner_id text,cancelled_at timestamptz,due_at timestamptz,created_at timestamptz,wait_minutes int);
   create table campaign_wa_rich_messages(id text,batch_id text,owner_id text,connection_id text,group_jid text,state text,attempts int,due_at timestamptz,kind text default 'image');
   create table campaign_dispatch_presence(device_id text,connection_id text,session_ready bool,seen_at timestamptz,bridge_version text default 'wa-text-v1');
   create table connect_wa_reconnect_requests(id uuid,owner_id text,device_id text,connection_id text,command text,result text,finished_at timestamptz,state text default 'queued',expires_at timestamptz default now()+interval '2 minutes',created_at timestamptz default now());
   create function campaign_product_wa_recheck_v1(text) returns bool language sql as $$select current_setting('fixture.eligible')='yes'$$;
   create table campaign_wa_rich_control(singleton bool,enabled bool);
   insert into campaign_wa_rich_control values(true,true);
   create table connect_config(paused bool);
   insert into connect_config values(false);
   create table connect_wa_selected_groups(connection_id text,group_jid text);
   insert into connect_wa_selected_groups values('link','group');
   create table campaign_wa_test_config(like campaign_wa_official_config);
   set fixture.eligible='yes';
   insert into connect_devices values ('windows','owner','approved','0.2.30',now());
   insert into connect_wa_connections values ('link','owner','windows','disconnected');
   insert into campaign_wa_official_config values(true,true,true,'owner','link','group');
   insert into campaign_wa_test_config select * from campaign_wa_official_config;
   insert into campaign_wa_rich_batches values ('batch','owner',null,now()+interval '1 minute',now(),null);
   insert into campaign_wa_rich_messages values ('1','batch','owner','link','group','waiting',0,now()+interval '1 minute'),
    ('2','batch','owner','link','group','waiting',0,now()+interval '1 minute');
  `);
  const migration=fs.readFileSync('release/campanhas-finalizacao-014/wa-deadline.candidate.sql','utf8');
  const helper=migration.slice(migration.indexOf('create function neo_private.campaign_wa_deadline_reached_01429'),migration.indexOf('create function public.neo_campaign_wa_schedule'));
  await db.exec(helper.replaceAll('p_batch uuid','p_batch text').replaceAll('(uuid,timestamptz)','(text,timestamptz)'));
  await db.exec(fs.readFileSync('release/campanhas-finalizacao-014/wa-preparation.'+environment+'.candidate.sql','utf8').replace(/do .*?begin[\s\S]*?campaign_wa_01429_contract_changed[\s\S]*?;\nend.*?;/,''));
  const prepare=async()=>(await db.query('select campaign_wa_prepare_01429() n')).rows[0].n;
  await db.exec("update campaign_wa_rich_messages set group_jid='other'; insert into connect_wa_selected_groups values('link','other')");
  assert.equal(await prepare(),0,'group outside the fixed allowlist');
  await db.exec("update campaign_wa_rich_messages set group_jid='group'");
  if(environment==='teste'){
   await db.exec("update campaign_wa_rich_messages set kind='album'");
   assert.equal(await prepare(),0,'Windows 0.2.30 has no album capability');
   await db.exec("update campaign_wa_rich_messages set kind='file'");
  }
  const rejects=[
   ["update campaign_wa_rich_batches set wait_minutes=15; update campaign_wa_rich_messages set due_at=now()-interval '15 minutes'","update campaign_wa_rich_batches set wait_minutes=null; update campaign_wa_rich_messages set due_at=now()+interval '1 minute'"],
   ["insert into campaign_dispatch_presence values('windows','link',true,now())","delete from campaign_dispatch_presence"],
   ["update connect_devices set last_seen=now()-interval '1 minute 1 second'","update connect_devices set last_seen=now()"],
   ["update connect_wa_connections set status='revoked'","update connect_wa_connections set status='disconnected'"],
   ["update campaign_wa_rich_batches set cancelled_at=now()","update campaign_wa_rich_batches set cancelled_at=null"],
   ["update campaign_wa_rich_messages set state='uncertain'","update campaign_wa_rich_messages set state='waiting'"],
   ["update campaign_wa_rich_messages set state='accepted'","update campaign_wa_rich_messages set state='waiting'"],
   ["update campaign_wa_rich_messages set state='started' where id='1'","update campaign_wa_rich_messages set state='waiting'"],
   ["update campaign_wa_rich_messages set due_at=now()-interval '16 minutes'","update campaign_wa_rich_messages set due_at=now()+interval '1 minute'"],
   ["delete from connect_wa_selected_groups","insert into connect_wa_selected_groups values('link','group')"],
   ["update connect_config set paused=true","update connect_config set paused=false"],
   ["set fixture.eligible='no'","set fixture.eligible='yes'"]
  ];
  for(const [disable,restore] of rejects){await db.exec(disable);assert.equal(await prepare(),0,disable);await db.exec(restore);}
  await db.exec("update connect_wa_connections set status='connected'");
  if(environment==='production'){
   await db.exec("update campaign_wa_official_config set group_jid=null; insert into connect_wa_selected_groups values('link','other'); update campaign_wa_rich_messages set group_jid='other'");
  }
  assert.equal(await prepare(),1);
  assert.equal(await prepare(),0);
  await db.exec("delete from connect_wa_reconnect_requests; update campaign_wa_rich_batches set due_at=created_at; update campaign_wa_rich_messages set due_at=now(); update campaign_wa_official_config set schedule_enabled=false");
  assert.equal(await prepare(),1,'immediate publication');
  assert.equal(await prepare(),0);
  await db.exec("update connect_wa_reconnect_requests set state='failed',result='no_saved_session',created_at=now()-interval '8 minutes',finished_at=now()-interval '7 minutes'");
  assert.equal(await prepare(),0);
  await db.exec("insert into campaign_dispatch_presence values('windows','link',true,now()-interval '6 minutes')");
  assert.equal(await prepare(),1);
  assert.deepEqual((await db.query('select distinct state,attempts from campaign_wa_rich_messages')).rows,[{state:'waiting',attempts:0}]);
 }finally{await db.close();}
});
