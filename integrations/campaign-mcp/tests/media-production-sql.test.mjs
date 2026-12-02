import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';

test('closed Production JPEG SQL contract validates lease, connection and Storage version in a disposable database',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`
   create role anon; create role authenticated; create role neo_connect_ai_broker;
   create schema neo_private; create schema storage; create schema auth;
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql as $$select '{"iss":"https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1"}'::jsonb$$;
   create function neo_private.campaign_admin_allowed() returns boolean language sql as 'select true';
   create table neo_private.connect_ai_environment(project_ref text, drafts_enabled boolean);
   insert into neo_private.connect_ai_environment values('cpslafpzjtbpmoxxysaa',true);
   create table storage.buckets(id text, public boolean);
   insert into storage.buckets values('neo-campaign-images',false);
   create table storage.objects(bucket_id text,name text,version text,metadata jsonb);
   create table neo_private.connect_ai_connections(id uuid primary key,owner_id uuid,revoked_at timestamptz,expires_at timestamptz,scopes text[]);
   create table neo_private.connect_ai_sessions(connection_id uuid,expires_at timestamptz);
   create table neo_private.admin_members(user_id uuid);
   create table neo_private.campaign_central_groups(campaign_id uuid,owner_id uuid,deleted_at timestamptz,archived_at timestamptz,paused_at timestamptz);
   create table neo_private.campaign_central_publications(id uuid,campaign_id uuid,editor_id uuid,deleted_at timestamptz);
   create table neo_private.campaign_dispatch_batch(editor_id uuid);
   create table neo_private.campaign_wa_rich_batches(editor_id uuid);
   create table neo_private.campaign_weekly_series(source_publication uuid);
   create table neo_private.campaign_product_revisions(editor_id uuid);
   create table neo_private.campaign_editor_versions(editor_id uuid, owner_id uuid, revision integer, channel text, draft jsonb);
   create function public.neo_connect_ai_text_draft_v1(uuid,text,jsonb) returns jsonb language sql as 'select null::jsonb';
   create function public.neo_campaign_central_v1(p_action text,p_data jsonb) returns jsonb language plpgsql as $$
   declare publication uuid:=(p_data->>'publication_id')::uuid; next_revision int:=(p_data->>'revision')::int+1;
   begin
    assert p_action='save';
    if next_revision=1 then insert into neo_private.campaign_central_publications values(publication,
     (p_data->>'campaign_id')::uuid,publication,null);end if;
    insert into neo_private.campaign_editor_versions values(publication,auth.uid(),next_revision,'whatsapp',p_data->'draft');
    return jsonb_build_object('revision',next_revision);
   end$$;
  `);
  const [{text_hash,central_hash}]=(await db.query(`select
   md5(pg_get_functiondef('public.neo_connect_ai_text_draft_v1(uuid,text,jsonb)'::regprocedure)) text_hash,
   md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) central_hash`)).rows;
  const candidate=readFileSync(new URL('../../../release/connect-ai/central-20261201/media-tickets-jpeg.production.candidate.sql',import.meta.url),'utf8');
  await db.exec(candidate.replaceAll('ee655cd06f56c0995be209b434dd33df',text_hash).replace('c41b803181c6863f83940268cc4ea3b2',central_hash));
  const writer=readFileSync(new URL('../../../release/connect-ai/central-20261201/drafts-jpeg.production.candidate.sql',import.meta.url),'utf8');
  await db.exec(writer.replaceAll('c41b803181c6863f83940268cc4ea3b2',central_hash));
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const connection=id(1),owner=id(2),ticket=id(3),campaignId=id(4),publicationId=id(5),blockId=id(6);
  const call=async(action,data={},actor=owner)=>(await db.query(
   'select neo_private.connect_ai_media_ticket($1,$2,$3,$4,$5) as value',[connection,actor,ticket,action,data])).rows[0].value;
  await assert.rejects(call('inspect'),{code:'42501'});
  await db.exec("update neo_private.connect_ai_environment set media_enabled=true");
  await db.query("insert into neo_private.connect_ai_connections values($1,$2,null,now()+interval '1 hour',array['campaigns:read','campaigns:drafts'])",[connection,owner]);
  await db.query("insert into neo_private.connect_ai_sessions values($1,now()+interval '1 hour')",[connection]);
  await db.query("insert into neo_private.admin_members values($1)",[owner]);
  await db.query("insert into neo_private.campaign_central_groups values($1,$2,null,null,null)",[campaignId,owner]);
  const payload={campaignId,publicationId,blockId,revision:0,channel:'whatsapp',mime:'image/jpeg',size:100,name:'sintetico.jpg'};
  await assert.rejects(call('issue',{...payload,mime:'application/pdf'}),{code:'22023'});
  assert.deepEqual(await call('issue',payload),await call('issue',payload));
  await assert.rejects(call('issue',{...payload,blockId:id(7)}),{code:'23505'});
  await assert.rejects(call('inspect',{},id(9)),{code:'42501'});
  const {leaseId,path}=await call('claim');
  await assert.rejects(call('claim'),{code:'55000'});
  await assert.rejects(call('observe',{leaseId}),{code:'55000'});
  await db.query("insert into storage.objects values('neo-campaign-images',$1,'v1','{\"size\":100,\"mimetype\":\"image/jpeg\"}')",[path]);
  const observed=await call('observe',{leaseId});
  assert.equal(observed.storageVersion,'v1');
  const finish={leaseId,state:'stored',sha256:'a'.repeat(64),storageVersion:'v1'};
  await assert.rejects(call('finish',{...finish,storageVersion:'wrong'}),{code:'55000'});
  assert.equal((await call('finish',finish)).storageVersion,'v1');
  const write=async request=>(await db.query('select public.neo_connect_ai_jpeg_draft_v1($1,$2) value',[connection,request])).rows[0].value;
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
  const save={campaign_id:campaignId,publication_id:publicationId,request_id:id(20),revision:0,draft:{
   title:'Sintético',timezone:'America/Sao_Paulo',audience:'all',groups:[],planned_local:'',
   blocks:[{id:blockId,type:'image',text:'Primeira legenda',ticket_id:ticket}]
  }};
  await db.exec("update storage.objects set version='v2'");
  await assert.rejects(write(save),{code:'55000'});
  await assert.rejects(call('inspect'),{code:'55000'});
  await db.exec("update storage.objects set version='v1'");
  assert.deepEqual(await write(save),{revision:1});
  assert.deepEqual(await write(save),{revision:1});
  const {rows:[native]}=await db.query("select draft from neo_private.campaign_editor_versions where revision=1");
  assert.equal(native.draft.blocks[0].media_path,path);
  assert.equal(native.draft.blocks[0].ticket_id,undefined);
  await db.query("select public.neo_campaign_central_v1('save',$1)",[{...save,revision:1,draft:native.draft}]);
  const edit={...save,request_id:id(21),revision:2,draft:{...native.draft,blocks:[{...native.draft.blocks[0],text:''}]}};
  await assert.rejects(write({...edit,revision:1}),{code:'40001'});
  await assert.rejects(write({...edit,draft:{...edit.draft,blocks:[{...edit.draft.blocks[0],media_path:'fake'}]}}),{code:'55000'});
  const competing={...edit,request_id:id(22),draft:{...edit.draft,title:'Outra revisão'}};
  const attempts=await Promise.allSettled([write(edit),write(competing)]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(attempts.find(x=>x.status==='rejected').reason.code,'40001');
  assert.deepEqual(await write(attempts[0].status==='fulfilled'?edit:competing),{revision:3});
  await assert.rejects(write(save),{code:'40001'});
  const nativeOriginals=readFileSync(new URL('../../../release/pacote-final-20261125/campaign_official_app_popup_candidate.sql',import.meta.url),'utf8');
  await db.exec(nativeOriginals.slice(nativeOriginals.indexOf('create function neo_private.campaign_original_valid'),
   nativeOriginals.indexOf('create function neo_private.campaign_app_settings_valid')));
  await db.exec("insert into storage.buckets values('neo-campaign-originals',false); update neo_private.connect_ai_environment set media_originals_enabled=true");
  for(const [index,mime,ext] of [[0,'application/pdf','pdf'],[1,'video/mp4','mp4']]){
   const originalTicket=id(30+index),originalPub=id(32+index),originalBlock=id(34+index);
   const media=async(action,data={})=>(await db.query(
    'select neo_private.connect_ai_media_ticket($1,$2,$3,$4,$5) value',[connection,owner,originalTicket,action,data])).rows[0].value;
   const original={...payload,publicationId:originalPub,blockId:originalBlock,mime,name:'sintetico.'+ext};
   await assert.rejects(media('issue',{...original,size:5242881}),{code:'22023'});
   await media('issue',original);
   const claimed=await media('claim');
   assert.equal(claimed.bucket,'neo-campaign-originals');
   assert.equal(claimed.path,owner+'/'+originalTicket+'.'+ext);
   await db.query("insert into storage.objects values('neo-campaign-originals',$1,'original-v1',$2)",[claimed.path,{size:100,mimetype:mime}]);
   const versioned=await media('observe',{leaseId:claimed.leaseId});
   await media('finish',{leaseId:claimed.leaseId,state:'stored',sha256:'a'.repeat(64),storageVersion:versioned.storageVersion});
   const request={...save,publication_id:originalPub,request_id:id(36+index),draft:{...save.draft,
    blocks:[{id:originalBlock,type:'file',text:'Legenda',ticket_id:originalTicket}]}};
   await assert.rejects(write({...request,draft:{...request.draft,blocks:[{...request.draft.blocks[0],type:'image'}]}}),{code:'55000'});
   assert.deepEqual(await write(request),{revision:1});
   const {rows:[storedOriginal]}=await db.query('select draft from neo_private.campaign_editor_versions where editor_id=$1',[originalPub]);
   assert.equal(storedOriginal.draft.blocks[0].name,'sintetico.'+ext);
   assert.equal(storedOriginal.draft.blocks[0].media_path,claimed.path);
  }
  const material=id(61),document=id(62),libraryPub=id(63);
  await db.exec(`
   create function public.neo_campaign_editor_v1(text,jsonb) returns jsonb language sql as
    $$select jsonb_build_array(jsonb_build_object('id','${material}','label','Material autorizado'))$$;
   create function public.neo_library(text,jsonb) returns jsonb language sql as
    $$select case when current_setting('fixture.library_allowed',true)='yes'
      then jsonb_build_object('material',jsonb_build_object('id','${material}')) end$$;
  `);
  const withLibrary={...save,publication_id:libraryPub,request_id:id(64),draft:{...save.draft,blocks:[
   {id:document,type:'document',ref:material,reference_search:'Material',text:'Legenda'}
  ]}};
  await assert.rejects(write(withLibrary),{code:'55000'});
  await db.exec("select set_config('fixture.library_allowed','yes',false)");
  await assert.rejects(write({...withLibrary,draft:{...withLibrary.draft,blocks:[
   {...withLibrary.draft.blocks[0],media_path:'forged'}
  ]}}),{code:'22023'});
  assert.deepEqual(await write(withLibrary),{revision:1});
  const {rows:[library]}=await db.query('select draft from neo_private.campaign_editor_versions where editor_id=$1',[libraryPub]);
  assert.deepEqual(library.draft.blocks,[{id:document,type:'document',ref:material,label:'Material autorizado',text:'Legenda'}]);
  await db.exec("update neo_private.connect_ai_connections set revoked_at=now()");
  await assert.rejects(call('inspect'),{code:'42501'});
  await db.exec(readFileSync(new URL('../../../release/connect-ai/central-20261201/drafts-jpeg.production.rollback.sql',import.meta.url),'utf8'));
  assert.equal((await db.query(`select has_function_privilege('authenticated',
   'public.neo_connect_ai_jpeg_draft_v1(uuid,jsonb)','execute') allowed`)).rows[0].allowed,false);
  await db.exec(readFileSync(new URL('../../../release/connect-ai/central-20261201/media-tickets-jpeg.production.rollback.sql',import.meta.url),'utf8'));
  const {rows:[rollback]}=await db.query(`select media_enabled,
   has_function_privilege('neo_connect_ai_broker','neo_private.connect_ai_media_ticket(uuid,uuid,uuid,text,jsonb)','execute') as broker_exec,
   (select count(*)::int from neo_private.connect_ai_media_tickets) as retained
   from neo_private.connect_ai_environment`);
  assert.deepEqual(rollback,{media_enabled:false,broker_exec:false,retained:3});

 }finally{await db.close();}
});
