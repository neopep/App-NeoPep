const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const root='release/campanhas-bloco-produto/';
const read=name=>fs.readFileSync(root+name,'utf8');

test('Connect remoto renova somente grupos autorizados e rejeita revisão concorrente',async()=>{
 const db=new PGlite();
 const owner='00000000-0000-4000-8000-000000000001',device='00000000-0000-4000-8000-000000000002';
 const link='00000000-0000-4000-8000-000000000003';
 const request=n=>'00000000-0000-4000-8000-00000000000'+n;
 const payload=groups=>groups.map(group=>({group_jid:group,display_name:'Atualizado',participant_count:7}));
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema neo_private;create schema auth;
  create function auth.uid() returns uuid language sql as $$select current_setting('fixture.owner',true)::uuid$$;
  create function neo_private.campaign_admin_allowed() returns boolean language sql as $$select current_setting('fixture.admin',true)='yes'$$;
  create table neo_private.connect_devices(id uuid primary key,owner_id uuid,state text,version text,secret_hash bytea);
  create function public.neo_connect_admin(text,jsonb) returns text language sql as $$select 'connect_wa_reconnect_admin'$$;
  create function public.neo_connect_device(text,uuid,text,jsonb) returns text language sql as $$select 'connect_wa_reconnect_device'$$;`);
  await db.exec(fs.readFileSync('tests/fixtures/connect/whatsapp-grupos.sql','utf8').split('create function public.neo_connect_wa_replace_selection')[0]);
  await db.exec(read('connect-reconnect.candidate.sql').split('do $migration$')[0]+'commit;');
  await db.exec(read('connect-sync-groups.candidate.sql'));
  await db.query("select set_config('fixture.owner',$1,false),set_config('fixture.admin','yes',false)",[owner]);
  const secret='a'.repeat(64);
  await db.query("insert into neo_private.connect_devices values($1,$2,'approved','0.2.30',sha256(convert_to($3,'UTF8')))",[device,owner,secret]);
  await db.query("insert into neo_private.connect_wa_connections(id,owner_id,device_id,label,revision) values($1,$2,$3,'Fixture',1)",[link,owner,device]);
  await db.query("insert into neo_private.connect_wa_selected_groups(connection_id,group_jid,display_name) values($1,'7@g.us','Anterior')",[link]);
  const admin=async(id)=>(await db.query("select neo_private.connect_wa_reconnect_admin('wa_reconnect_request',$1) result",[{id:device,request_id:id,command:'sync_groups'}])).rows[0].result;
  const rpc=async(action,data,key=secret)=>(await db.query('select neo_private.connect_wa_reconnect_device($1,$2,$3,$4) result',[action,device,key,data])).rows[0].result;
  const claim=()=>rpc('wa_reconnect_claim',{connection_id:link});
  const finish=(job,groups)=>rpc('wa_reconnect_finish',{id:job.id,connection_id:link,fence:job.fence,result:'groups_synced',groups});
  await db.exec("update neo_private.connect_devices set version='0.2.29'");
  await assert.rejects(admin(request(4)),/connect_device_unavailable/);
  await db.exec("update neo_private.connect_devices set version='0.2.30'");
  await admin(request(4));
  await assert.rejects(rpc('wa_reconnect_claim',{connection_id:link},'b'.repeat(64)),/autorizado/);
  const job=await claim();assert.equal(job.command,'sync_groups');
  assert.equal(await claim(),null);
  await assert.rejects(finish({...job,fence:request(9)},payload(['7@g.us'])),/unavailable/);
  const groups=payload(['7@g.us','8@g.us']);
  assert.deepEqual(await finish(job,groups),{ok:true,revision:2});
  assert.deepEqual(await finish(job,groups),{ok:true,revision:2});
  const current=()=>db.query('select group_jid,display_name from neo_private.connect_wa_selected_groups');
  assert.deepEqual((await current()).rows,[{group_jid:'7@g.us',display_name:'Atualizado'}]);
  await db.exec("update neo_private.connect_wa_reconnect_requests set created_at=clock_timestamp()-interval '20 seconds'");
  await admin(request(5));const concurrent=await claim();
  await db.exec("update neo_private.connect_wa_connections set revision=3;update neo_private.connect_wa_selected_groups set display_name='Manual'");
  assert.deepEqual(await finish(concurrent,groups),{ok:true});
  assert.equal((await current()).rows[0].display_name,'Manual');
  await db.exec("update neo_private.connect_wa_connections set status='revoked';update neo_private.connect_wa_reconnect_requests set created_at=clock_timestamp()-interval '20 seconds'");
  await assert.rejects(admin(request(6)),/single_binding/);
  assert.equal(await claim(),null);
 }finally{await db.close();}
});

test('candidata de versões exige fingerprint e insere 0.2.30 nos filtros existentes',async()=>{
 const db=new PGlite();
 const signatures=['public.neo_campaign_dispatch_device_v1(text,uuid,text,jsonb)','public.neo_campaign_rich_admin_v1(text,jsonb)','public.neo_campaign_rich_device_v1(text,uuid,text,jsonb)','neo_private.campaign_wa_auto_rebind(uuid,uuid,uuid)'];
 try{
  await db.exec('create schema neo_private');
  for(const sig of signatures)await db.exec(`create function ${sig} returns boolean language sql as $$ select '0.2.30' in ('0.2.28','0.2.29') $$`.replace("select '0.2.30'","select current_setting('fixture.version',true)"));
  const candidate=read('connect-030-compat.candidate.sql');
  await assert.rejects(db.exec(candidate),/Review Connect version gates/);
  await db.exec('rollback');
  const approvals={};
  for(const sig of signatures)approvals[sig]=(await db.query('select md5(pg_get_functiondef($1::regprocedure)) hash',[sig])).rows[0].hash;
  await db.query("select set_config('neopep.connect_030_contracts',$1,false)",[JSON.stringify(approvals)]);
  await db.exec(candidate);
  await db.exec("select set_config('fixture.version','0.2.30',false)");
  assert.equal((await db.query("select public.neo_campaign_rich_admin_v1('', '{}'::jsonb) accepted")).rows[0].accepted,true);
  await db.exec("select set_config('fixture.version','0.2.31',false)");
  assert.equal((await db.query("select public.neo_campaign_rich_admin_v1('', '{}'::jsonb) accepted")).rows[0].accepted,false);
 }finally{await db.close();}
});
