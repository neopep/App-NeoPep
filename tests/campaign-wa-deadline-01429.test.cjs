const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const migration=name=>fs.readFileSync('release/campanhas-finalizacao-014/wa-deadline.'+name+'.sql','utf8');
test('deadline migration guards claim and start, preserves legacy batches and reverses safely',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create schema neo_private;create schema auth;
   create role anon;create role authenticated;create role service_role;
   create function auth.uid() returns uuid language sql as $$ select '10000000-0000-4000-8000-000000000001'::uuid $$;
   create function neo_private.campaign_admin_allowed() returns bool language sql as $$ select true $$;
   create table neo_private.campaign_wa_rich_batches(id uuid primary key,owner_id uuid,cancelled_at timestamptz,editor_id uuid,due_at timestamptz,revision int default 1);
   create table neo_private.campaign_wa_rich_messages(id uuid primary key,batch_id uuid,owner_id uuid,connection_id uuid,state text,due_at timestamptz,
    lease_until timestamptz,fence uuid,device_id uuid,attempts int);
   create function public.neo_campaign_central_v1(text,jsonb) returns jsonb language sql as $$select $2$$;
   create function public.neo_campaign_rich_device_v1(p_action text,p_device uuid,p_secret text,p_data jsonb)
   returns jsonb language plpgsql as $$
   declare m neo_private.campaign_wa_rich_messages;
   begin
    if p_action='claim' then
     select job.* into m from neo_private.campaign_wa_rich_messages job
     join neo_private.campaign_wa_rich_batches b on b.id=job.batch_id
     where true and b.cancelled_at is null and job.state='waiting' and job.due_at<=now() limit 1;
     return to_jsonb(m);
    end if;
    select * into m from neo_private.campaign_wa_rich_messages where state='leased';
    update neo_private.campaign_wa_rich_messages set state='started' where id=m.id;
    return to_jsonb(m);
   end;$$;
   insert into neo_private.campaign_wa_rich_batches values('10000000-0000-4000-8000-000000000002',auth.uid(),null,'10000000-0000-4000-8000-000000000004',now()-interval '16 minutes');
   insert into neo_private.campaign_wa_rich_messages values('10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000002',auth.uid(),null,'waiting',now()-interval '16 minutes',null,null,null,0);
  `);
  const definition=(await db.query("select pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure) d")).rows[0].d;
  const hash=createHash('md5').update(definition).digest('hex');
  const fixtureSql=name=>migration(name).replace('6f1d6241d58f9b51a02038176998dc3e',hash);
  await db.exec(fixtureSql('candidate'));
  const action=async name=>(await db.query('select neo_campaign_rich_device_v1($1,null,null,null) r',[name])).rows[0].r;
  assert.equal((await action('claim')).state,'waiting');
  await db.exec('update neo_private.campaign_wa_rich_batches set wait_minutes=0');
  assert.equal((await action('claim')).state,'waiting');
  await db.exec('update neo_private.campaign_wa_rich_batches set wait_minutes=15');
  assert.equal((await action('claim')).state,null);
  await db.exec("update neo_private.campaign_wa_rich_messages set state='leased',attempts=1");
  assert.equal(await action('start'),null);
  assert.equal((await db.query('select state from neo_private.campaign_wa_rich_messages')).rows[0].state,'waiting');
  await db.exec(`
   create table neo_private.campaign_admin_notices(owner_id uuid,event_key text unique,kind text,title text,body text,created_at timestamptz default now());
   create table neo_private.campaign_admin_notice_control(singleton bool,publication_notices_started_at timestamptz);
   insert into neo_private.campaign_admin_notice_control values(true,now()-interval '1 day');
   create table neo_private.campaign_wa_rich_audit(message_id uuid,event text,recorded_at timestamptz default now());
   create table neo_private.campaign_editor_versions(editor_id uuid,revision int,owner_id uuid,channel text,draft jsonb);
   create table neo_private.campaign_product_revisions(editor_id uuid,revision int,owner_id uuid,draft jsonb);
   create table neo_private.campaign_central_publications(id uuid,editor_id uuid,campaign_id uuid);
   create table neo_private.campaign_central_groups(campaign_id uuid,owner_id uuid);
   create table neo_private.campaigns(id uuid,title text);
   insert into neo_private.campaign_central_publications select id,editor_id,id from neo_private.campaign_wa_rich_batches;
   insert into neo_private.campaign_central_groups select id,owner_id from neo_private.campaign_wa_rich_batches;
   insert into neo_private.campaigns select id,'Campanha fictícia' from neo_private.campaign_wa_rich_batches;
  `);
  await db.exec(`
   create table neo_private.connect_wa_connections(id uuid,owner_id uuid,device_id uuid,status text);
   create table neo_private.connect_devices(id uuid,owner_id uuid,state text,last_seen timestamptz);
   create table neo_private.campaign_dispatch_presence(device_id uuid,connection_id uuid,session_ready bool,bridge_version text,seen_at timestamptz);
   create table neo_private.connect_wa_reconnect_requests(id uuid,owner_id uuid,connection_id uuid,device_id uuid,command text,state text,result text,finished_at timestamptz,expires_at timestamptz,created_at timestamptz);
  `);
  await db.exec(fs.readFileSync('release/campanhas-finalizacao-014/wa-preparation-status.candidate.sql','utf8'));
  const diagnosed=(await db.query("select neo_private.campaign_wa_preparation_state_01429('10000000-0000-4000-8000-000000000002') s")).rows[0].s;
  assert.equal(diagnosed,'computer_offline');
  await db.exec(fs.readFileSync('release/campanhas-finalizacao-014/wa-deadline-notices.candidate.sql','utf8'));
  await db.exec('select neo_private.campaign_wa_deadline_notices_01429();select neo_private.campaign_wa_deadline_notices_01429()');
  const notices=(await db.query('select kind,title from neo_private.campaign_admin_notices')).rows;
  assert.deepEqual(notices,[{kind:'group_failed',title:'Prazo de envio WhatsApp atingido'}]);
  await db.exec("update neo_private.campaign_wa_rich_batches set wait_minutes=0; select neo_private.campaign_wa_preparation_notices_01429()");
  assert.equal((await db.query("select count(*)::int n from neo_private.campaign_admin_notices where event_key like '%:computer_offline'")).rows[0].n,1);
  assert.equal((await db.query("select count(*)::int n from neo_private.campaign_admin_notices where event_key like '%:dispatch_resumed'")).rows[0].n,0);
  await db.exec("insert into neo_private.campaign_wa_rich_audit(message_id,event) select id,'started' from neo_private.campaign_wa_rich_messages; select neo_private.campaign_wa_preparation_notices_01429();select neo_private.campaign_wa_preparation_notices_01429()");
  assert.equal((await db.query("select count(*)::int n from neo_private.campaign_admin_notices where event_key like '%:dispatch_resumed'")).rows[0].n,1);
  await db.exec("update neo_private.campaign_wa_rich_batches set wait_minutes=15");
  await assert.rejects(db.exec(fixtureSql('rollback')),/pending_batches_require_review/);
  await db.exec('rollback; update neo_private.campaign_wa_rich_batches set cancelled_at=now()');
  await db.exec(fixtureSql('rollback'));
  assert.equal((await db.query("select pg_get_functiondef('public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)'::regprocedure) d")).rows[0].d,definition);
 }finally{await db.close();}
});

test('Central enables rescheduling only for a wholly waiting and expired private publication',()=>{
 const source=fs.readFileSync('dist/admin/campaign-central.js','utf8');
 const canEdit=new Function(source.slice(source.indexOf(' function canEditScheduled'),source.indexOf(' function groupLine'))+'return canEditScheduled')();
 const batch={due_at:'2026-11-30T16:00:00Z',origin:'schedule',deadline_reached:true,states:['waiting','waiting']};
 const now=Date.parse('2026-11-30T17:00:00Z');
 assert.equal(canEdit({private_format:true,batches:[batch]},now),true);
 assert.equal(canEdit({batches:[batch]},now),false);
 for(const state of ['accepted','uncertain','leased','started','refused','cancelled']){
  assert.equal(canEdit({private_format:true,batches:[{...batch,states:['waiting',state]}]},now),false);
 }
});
