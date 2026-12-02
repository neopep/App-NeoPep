import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sqlFile=name=>readFileSync(new URL('../../../release/'+name,import.meta.url),'utf8');
const candidate=name=>sqlFile('connect-ai/central-20261201/'+name+'.production.candidate.sql');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('candidate App save and native copy preserve verified media and reject drift atomically',async()=>{
 const db=new PGlite(),owner=id(1),conn=id(2),parent=id(3),pub=id(4),ticket=id(5),photo=id(6);
 try{
  await db.exec(`
   create schema auth; create schema neo_private; create schema storage; create role anon; create role authenticated;
   create function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$;
   create function auth.jwt() returns jsonb language sql as $$select '{"iss":"https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1"}'::jsonb$$;
   create function neo_private.campaign_admin_allowed() returns boolean language sql as $$select true$$;
   create table neo_private.connect_ai_environment(project_ref text,drafts_enabled bool,app_read_enabled bool,app_drafts_enabled bool,media_enabled bool);
   insert into neo_private.connect_ai_environment values('cpslafpzjtbpmoxxysaa',true,true,true,true);
   create table neo_private.connect_ai_connections(id uuid,owner_id uuid,revoked_at timestamptz,expires_at timestamptz,scopes text[]);
   insert into neo_private.connect_ai_connections values('${conn}','${owner}',null,now()+interval '1 hour',array['campaigns:read','campaigns:drafts','campaigns:media','campaigns:app-drafts']);
   create table neo_private.connect_ai_sessions(connection_id uuid,expires_at timestamptz);
   insert into neo_private.connect_ai_sessions values('${conn}',now()+interval '1 hour');
   create table neo_private.campaigns(id uuid,title text,status text,popup_enabled bool,push_requested bool,whatsapp_enabled bool);
   insert into neo_private.campaigns values('${parent}','Fixture','draft',false,false,false);
   create table neo_private.campaign_app_groups(campaign_id uuid,owner_id uuid,request_id uuid,deleted_at timestamptz,archived_at timestamptz,paused_at timestamptz);
   insert into neo_private.campaign_app_groups(campaign_id,owner_id) values('${parent}','${owner}');
   create table neo_private.campaign_central_groups(like neo_private.campaign_app_groups);
   create table neo_private.campaign_app_publications(id uuid,campaign_id uuid,deleted_at timestamptz,created_at timestamptz default now());
   create table neo_private.campaign_central_publications(id uuid,editor_id uuid,campaign_id uuid,deleted_at timestamptz,created_at timestamptz default now());
   create table neo_private.campaign_editor_versions(editor_id uuid,owner_id uuid,channel text,source_id uuid,campaign_id uuid,revision int,request_id uuid,draft jsonb);
   create table neo_private.campaign_app_official_batches(editor_id uuid);
   create table neo_private.campaign_dispatch_batch(editor_id uuid);
   create table neo_private.campaign_wa_rich_batches(editor_id uuid);
   create table neo_private.campaign_product_revisions(editor_id uuid);
   create table neo_private.campaign_channel_copies(owner_id uuid,request_id uuid,source_id uuid,target_id uuid,source_channel text,rule_snapshot jsonb);
   create table neo_private.campaign_weekly_series(id uuid,campaign_id uuid,owner_id uuid,state text,source_publication uuid,rule jsonb,created_at timestamptz);
   create table neo_private.campaign_weekly_occurrences(series_id uuid,local_time timestamp);
   create table neo_private.connect_ai_media_tickets(id uuid,owner_id uuid,connection_id uuid,channel text,campaign_id uuid,publication_id uuid,block_id uuid,revision int,state text,expires_at timestamptz,storage_version text,mime text,sha256 text,size_bytes int,filename text);
   insert into neo_private.connect_ai_media_tickets values('${ticket}','${owner}','${conn}','app','${parent}','${pub}','${photo}',0,'stored',now()+interval '1 hour','v1','image/jpeg',repeat('a',64),100,'fixture.jpg');
   create table storage.objects(name text,version text,metadata jsonb,bucket_id text);
   create table storage.buckets(id text,public bool);
   insert into storage.buckets values('neo-campaign-images',false);
   insert into storage.objects values('${owner}/${ticket}.jpg','v1','{"size":100,"mimetype":"image/jpeg"}','neo-campaign-images');
   create function public.neo_campaign_editor_v1(text,jsonb) returns jsonb language sql as
    $$select jsonb_build_array(jsonb_build_object('id','${id(9)}','label','Biblioteca sintética'))$$;
   create function public.neo_library(text,jsonb) returns jsonb language sql as
    $$select case when current_setting('fixture.library_revoked',true) is distinct from 'yes'
     then jsonb_build_object('material',jsonb_build_object('id','${id(9)}')) end$$;
   create function public.neo_campaign_central_v1(action text, data jsonb) returns jsonb language plpgsql as $fn$
    declare campaign uuid:=(data->>'campaign_id')::uuid; publication uuid:=(data->>'publication_id')::uuid;
     revision int:=(data->>'revision')::int+1; kind text; content jsonb:=data->'draft';
    begin
     if action='copy_capabilities' then return '{"enabled":true}';end if;
     if action='copy_channel' then return neo_private.campaign_copy_channel(data);end if;
     kind:=case when action like 'app_%' then 'app' else 'whatsapp' end;
     if action in ('create','app_create') then
      campaign:=gen_random_uuid();
      insert into neo_private.campaigns values(campaign,data->>'title','draft',false,false,false);
      if kind='app' then insert into neo_private.campaign_app_groups(campaign_id,owner_id) values(campaign,auth.uid());
      else insert into neo_private.campaign_central_groups(campaign_id,owner_id) values(campaign,auth.uid());end if;
      return jsonb_build_object('campaign_id',campaign);
     end if;
     if revision=1 then
      if kind='app' then insert into neo_private.campaign_app_publications(id,campaign_id) values(publication,campaign);
      else insert into neo_private.campaign_central_publications(id,editor_id,campaign_id) values(publication,publication,campaign);end if;
     end if;
     if current_setting('fixture.drop_block',true)='yes' then content:=content #- '{blocks,0}';end if;
     insert into neo_private.campaign_editor_versions values(publication,auth.uid(),kind,campaign,campaign,revision,(data->>'request_id')::uuid,content);
     return jsonb_build_object('revision',revision);
    end $fn$;
  `);
  const native=sqlFile('pacote-final-20261125/campaign_official_cross_channel_candidate.sql');
  await db.exec(native.slice(native.indexOf('create function neo_private.campaign_copy_channel'),native.indexOf('revoke all on function neo_private.campaign_copy_channel')));
  const [{central,copy}]=(await db.query(`select
   md5(pg_get_functiondef('public.neo_campaign_central_v1(text,jsonb)'::regprocedure)) central,
   md5(pg_get_functiondef('neo_private.campaign_copy_channel(jsonb)'::regprocedure)) copy`)).rows;
  const appNative=sqlFile('pacote-final-20261125/campaign_official_app_popup_candidate.sql');
  const settingsStart=appNative.indexOf('create function neo_private.campaign_app_settings_valid');
  const settingsEnd=appNative.indexOf('revoke all on function neo_private.campaign_app_settings_valid',settingsStart);
  await db.exec(appNative.slice(settingsStart,settingsEnd));
  await db.exec(candidate('rich-assets'));
  const fixtureHashes=source=>source.replaceAll('c41b803181c6863f83940268cc4ea3b2',central).replaceAll('3c618dbcbda0c8081b5390b10a23ffae',copy);
  await db.exec(fixtureHashes(candidate('app-rich-draft')));
  await db.exec(fixtureHashes(candidate('copy-rich')));
  await db.exec(candidate('copy-source'));
  const write=async input=>(await db.query("select public.neo_connect_ai_app_rich_draft_v1($1,'save',$2) v",[conn,input])).rows[0].v;
  const duplicate=async input=>(await db.query('select public.neo_connect_ai_copy_rich_v1($1,$2) v',[conn,input])).rows[0].v;
  const payload={campaign_id:parent,publication_id:pub,request_id:id(10),revision:0,draft:{
   title:'Sintético',groups:[],planned_local:'',timezone:'America/Sao_Paulo',audience:'all',blocks:[
    {id:photo,type:'image',text:'Legenda',ticket_id:ticket},
    {id:id(7),type:'text',text:'Texto'},
    {id:id(8),type:'document',text:'Biblioteca',ref:id(9),reference_search:'Sintética'}
   ]
  }};
  await assert.rejects(write(payload),{code:'42501'});
  await db.exec('update neo_private.connect_ai_environment set app_rich_drafts_enabled=true,copy_rich_enabled=true');
  assert.deepEqual(await write(payload),{revision:1});
  assert.deepEqual(await write(payload),{revision:1});
  const readSource=async revision=>(await db.query("select public.neo_connect_ai_copy_source_v1($1,$2,$3,'app',$4,$5,$6) v",
   [conn,parent,pub,revision,photo,ticket])).rows[0].v;
  await assert.rejects(readSource(0),{code:'40001'});
  const receipt=await readSource(1);
  assert.equal(receipt.uploadRevision,0);
  assert.equal(receipt.revision,1);
  assert.equal(receipt.storageVersion,'v1');
  assert.ok(!Object.hasOwn(receipt,'path'));
  const request={campaign_id:parent,channel:'app',request_id:id(11),confirmed:true,revisions:{[pub]:1}};
  await assert.rejects(duplicate({...request,revisions:{[pub]:2}}),{code:'40001'});
  await db.exec("select set_config('fixture.library_revoked','yes',false)");
  await assert.rejects(duplicate(request),{code:'55000'});
  await db.exec("select set_config('fixture.library_revoked','no',false); update storage.objects set version='v2'");
  await assert.rejects(duplicate(request),{code:'55000'});
  await db.exec("update storage.objects set version='v1'; select set_config('fixture.drop_block','yes',false)");
  await assert.rejects(duplicate(request),{code:'55000'});
  await db.exec("select set_config('fixture.drop_block','no',false)");
  await db.exec(`update neo_private.campaign_editor_versions set draft=jsonb_set(draft,'{blocks,2,media_path}','"synthetic/reference.jpg"')`);
  await assert.rejects(duplicate(request),{code:'22023'});
  await db.exec(`update neo_private.campaign_editor_versions set draft=draft #- '{blocks,2,media_path}'`);
  const whatsapp=await duplicate(request);
  assert.equal((await duplicate(request)).campaign_id,whatsapp.campaign_id);
  const [{editor_id:otherPub}]=(await db.query('select editor_id from neo_private.campaign_editor_versions where source_id=$1',[whatsapp.campaign_id])).rows;
  const again=await duplicate({campaign_id:whatsapp.campaign_id,channel:'whatsapp',request_id:id(12),confirmed:true,revisions:{[otherPub]:1}});
  assert.equal(again.channel,'app');
  const {rows}=await db.query('select draft from neo_private.campaign_editor_versions');
  assert.equal(rows.length,3);
  assert.deepEqual(rows[0],rows[1]);
  assert.deepEqual(rows[0],rows[2]);
  const [{queued}]=(await db.query('select (select count(*) from neo_private.campaign_wa_rich_batches)+(select count(*) from neo_private.campaign_app_official_batches) queued')).rows;
  assert.equal(Number(queued),0);
  const configure=async input=>(await db.query("select public.neo_connect_ai_app_rich_draft_v1($1,'configure',$2) v",[conn,input])).rows[0].v;
  const settings={audience:'all',targets:[],popup_enabled:true,push_requested:true,frequency_hours:24,max_views:2,
   priority:10,weekdays:[1,3],opens_at:'08:00',closes_at:'18:00',ends_local:''};
  const configuration={...payload,request_id:id(23),revision:1,draft:{...rows[0].draft,app_settings:settings}};
  await assert.rejects(configure({...configuration,draft:{...configuration.draft,title:'Tentativa de edição junto'}}),{code:'22023'});
  assert.deepEqual(await configure(configuration),{revision:2});
  assert.deepEqual(await configure(configuration),{revision:2});
 }finally{await db.close();}
});

test('adapter requires both consent scopes and verifies the target channel',async()=>{
 const {createProductionAppRich}=await import('../src/production-app-rich.mjs');
 let calls=0;
 const adapter=createProductionAppRich({enabled:true,authorizeCurrent:async()=>true,rpc:async(_p,name,args)=>{
  calls++;
  assert.equal(name,'neo_connect_ai_copy_rich_v1');
  assert.deepEqual(args.p_data.revisions,{[id(4)]:1});
  return {campaign_id:id(9),channel:'whatsapp'};
 }});
 const p={environment:'production',campaignAdmin:true,id:id(2),ownerId:id(1),scopes:['campaigns:read','campaigns:drafts','campaigns:app-drafts']};
 const request={campaignId:id(3),requestId:id(8),channel:'app',confirmed:true,revisions:{[id(4)]:1}};
 await assert.rejects(adapter.copy(p,request),/FORBIDDEN/);
 assert.equal(calls,0);
 p.scopes.push('campaigns:media');
 assert.deepEqual(await adapter.copy(p,request),{campaignId:id(9),channel:'whatsapp',reused:false});
});

test('copy preview pinpoints incompatible blocks and never exposes private paths',async()=>{
 const {reviewProductionRichCopy}=await import('../src/production-app-rich.mjs');
 const draft={audience:'all',groups:[],planned_local:'',blocks:[
  {id:id(5),type:'image',media_path:'private/path'},
  {id:id(6),type:'image',album_id:id(7),media_path:'private/album'},
  {id:'01432001-0000-4000-8000-000000000001',type:'text',text:'Legenda'},
  {id:id(8),type:'product_draft',product_media:[{path:'private/gallery'}]},
  {id:id(9),type:'document',media_path:'private/cover'},
  {id:'01421000-0000-4000-8000-000000000001',type:'text',text:'Legenda separada'}
 ]};
 const result=reviewProductionRichCopy('whatsapp',[{publicationId:id(2),revision:3,draft}]);
 assert.equal(result.state,'incompatible');
 assert.deepEqual(result.publications[0].issues,[
  {position:2,reason:'native_album_not_verified'},{position:3,reason:'attached_caption_not_verified'},
  {position:4,reason:'commercial_gallery_not_verified'},{position:5,reason:'library_cover_retention_not_verified'}
 ]);
 assert.doesNotMatch(JSON.stringify(result),/private/);
});
