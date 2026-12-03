import {openLocalFixture} from './local-postgres-fixture.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sqlFile=name=>readFileSync(new URL('../../../release/'+name,import.meta.url),'utf8');
const candidate=name=>sqlFile('connect-ai/central-20261201/'+name+'.production.candidate.sql');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');

async function openFixtureDatabase(){
 if(process.env.NEO_RETAINED_POSTGRES_RACE!=='1')return new PGlite();
 if(process.env.NEO_LOCAL_POSTGRES_FIXTURE_URL)return openLocalFixture('retention');
 const execute=promisify(execFile);
 const env={...process.env};
 for(const key of ['DOCKER_HOST','DOCKER_CONTEXT','DOCKER_TLS','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH'])delete env[key];
 const docker=async(...args)=>(await execute('docker',['--host=unix:///var/run/docker.sock',...args],{env,timeout:20_000})).stdout.trim();
 const container=await docker('run','-d','--pull=never','--rm','--network','none','-e','POSTGRES_HOST_AUTH_METHOD=trust',
  'postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d');
 const close=()=>docker('stop','-t','1',container);
 try{
  await docker('exec',container,'sh','-c','for i in $(seq 1 30); do pg_isready -h 127.0.0.1 -U postgres && exit 0; sleep 0.25; done; exit 1');
 }catch(error){await close();throw error;}
 async function exec(query){
  try{return await docker('exec',container,'psql','-XqtA','-U','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-c',query);}
  catch(error){error.code=/ERROR:\s+([0-9A-Z]{5}):/.exec(error.stderr||'')?.[1]||error.code;throw error;}
 }
 async function query(statement,args=[]){
  const sql=statement.replace(/\$(\d+)/g,(_,index)=>{
   const value=args[Number(index)-1];
   if(value===null)return 'null';
   const text=typeof value==='object'?JSON.stringify(value):String(value);
   return "'"+text.replaceAll("'","''")+"'";
  });
  if(!/^select\s/i.test(sql))return {rows:[],output:await exec(sql)};
  const data=await exec("select coalesce(json_agg(result),'[]') from ("+sql+") result");
  return {rows:JSON.parse(data)};
 }
 return {exec,query,close};
}

test('candidate App save and native copy preserve verified media and reject drift atomically',async()=>{
 const db=await openFixtureDatabase(),owner=id(1),conn=id(2),parent=id(3),pub=id(4),ticket=id(5),photo=id(6);
 try{
  await db.exec(`
   create table public.fixture_flags(key text primary key,value text);
   create schema auth; create schema neo_private; create schema storage; create role anon; create role authenticated; create role neo_connect_ai_broker; create role service_role;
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
   create table neo_private.campaign_wa_rich_messages(media_path text);
   create table neo_private.campaign_product_revisions(editor_id uuid);
   create table neo_private.campaign_channel_copies(owner_id uuid,request_id uuid,source_id uuid,target_id uuid,source_channel text,rule_snapshot jsonb);
   create table neo_private.campaign_weekly_series(id uuid,campaign_id uuid,owner_id uuid,state text,source_publication uuid,rule jsonb,created_at timestamptz);
   create table neo_private.campaign_weekly_occurrences(series_id uuid,local_time timestamp);
   create table neo_private.connect_ai_media_tickets(id uuid,owner_id uuid,connection_id uuid,channel text,campaign_id uuid,publication_id uuid,block_id uuid,revision int,state text,expires_at timestamptz,storage_version text,mime text,sha256 text,size_bytes int,filename text);
   insert into neo_private.connect_ai_media_tickets values('${ticket}','${owner}','${conn}','app','${parent}','${pub}','${photo}',0,'stored',now()+interval '1 hour','v1','image/jpeg',repeat('a',64),100,'fixture.jpg');
   create table storage.objects(name text,version text,metadata jsonb,bucket_id text,id uuid default gen_random_uuid() primary key);
   create table storage.buckets(id text,public bool);
   insert into storage.buckets values('neo-campaign-images',false);
   insert into storage.objects values('${owner}/${ticket}.jpg','v1','{"size":100,"mimetype":"image/jpeg"}','neo-campaign-images');
   create function public.neo_campaign_editor_v1(text,jsonb) returns jsonb language sql as
    $$select jsonb_build_array(jsonb_build_object('id','${id(9)}','label','Biblioteca sintética'))$$;
   create function public.neo_library(text,jsonb) returns jsonb language sql as
    $$select case when (select value from public.fixture_flags where key='library_revoked') is distinct from 'yes'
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
     if (select value from public.fixture_flags where key='drop_block')='yes' then content:=content #- '{blocks,0}';end if;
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
  await db.exec(candidate('copy-retained'));
  await db.exec(candidate('retained-media-protection'));
  await db.exec(candidate('retained-media-immutability'));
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
  await db.exec("insert into public.fixture_flags values('library_revoked','yes')");
  await assert.rejects(duplicate(request),{code:'55000'});
  await db.exec("update public.fixture_flags set value='no' where key='library_revoked'; update storage.objects set version='v2'");
  await assert.rejects(duplicate(request),{code:'55000'});
  await db.exec("update storage.objects set version='v1'; insert into public.fixture_flags values('drop_block','yes')");
  await assert.rejects(duplicate(request),{code:'55000'});
  await db.exec("update public.fixture_flags set value='no' where key='drop_block'");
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
  const retain=async(phase,args)=>(await db.query('select public.neo_connect_ai_retained_copy_v1($1,$2,$3) v',[conn,phase,args])).rows[0].v;
  const input={requestId:id(60),campaignId:parent,channel:'app',revisions:{[pub]:2}};
  await assert.rejects(retain('preview',input),{code:'42501'});
  await db.exec('update neo_private.connect_ai_environment set retained_copy_enabled=true');
  // Use the native caption helper in the disposable fixture, without patching dispatchers.
  const nativeCaption=sqlFile('campanhas-finalizacao-014/general-caption-attach-01432.prod.candidate.sql').split('do $patch$')[0];
  await db.exec(nativeCaption);
  await db.exec(`update neo_private.campaign_editor_versions set draft=jsonb_set(
   draft,'{blocks,0,album_id}',to_jsonb('${id(61)}'::text)) where editor_id='${pub}' and revision=2`);
  await assert.rejects(retain('preview',input),/copy_album_approval_required/);
  const captionMarker={id:'01432001-0000-4000-8000-000000000062',type:'text',text:'Legenda geral'};
  const {rows:[revision]}=await db.query('select draft from neo_private.campaign_editor_versions where editor_id=$1 and revision=2',[pub]);
  const blocks=revision.draft.blocks;
  await db.query("update neo_private.campaign_editor_versions set draft=jsonb_set(draft,'{blocks}',$2) where editor_id=$1 and revision=2",
   [pub,[blocks[0],captionMarker,...blocks.slice(1)]]);
  await assert.rejects(retain('preview',{...input,sequentialAlbum:true}),/copy_caption_unavailable/);
  const adapted=await retain('preview',{...input,sequentialAlbum:true,foldCaptions:true});
  assert.equal(adapted.media,1);
  await db.query("update neo_private.campaign_editor_versions set draft=jsonb_set(draft,'{blocks}',$2) where editor_id=$1 and revision=2",
   [pub,blocks.map(({album_id,...block})=>block)]);
  await db.exec(`create function public.neo_campaign_product_draft_v1(text,jsonb) returns jsonb
   language sql as $$select case when $1='get' then $2 end$$;`);
  const gallery={id:id(63),type:'product_draft',ref:id(64),text:'Produto sintético',
   product_media:[{caption:'Legenda individual'}]};
  const cover={...blocks[2],media_path:'synthetic/cover.jpg'};
  const setBlocks=async value=>db.query("update neo_private.campaign_editor_versions set draft=jsonb_set(draft,'{blocks}',$2) where editor_id=$1 and revision=2",[pub,value]);
  await setBlocks([gallery,captionMarker,cover]);
  const galleryInput={...input,requestId:id(65),foldCaptions:true,referenceGallery:true};
  await assert.rejects(retain('preview',galleryInput),/copy_library_cover_approval_required/);
  const referenceInput={...galleryInput,referenceLibraryCover:true};
  for(const [markers,error] of [
   [[{...captionMarker,text:'   '}],/campaign_general_caption_invalid/],
   [[{...captionMarker,text:'https://example.invalid/produto'}],/campaign_general_caption_limit_or_link/],
   [[captionMarker,{...captionMarker,id:'01432002-0000-4000-8000-000000000066'}],/campaign_general_caption_invalid/],
   [[{...captionMarker,text:'x'.repeat(1000)}],/campaign_general_caption_limit_or_link/]
  ]){
   await setBlocks([gallery,...markers,cover]);
   await assert.rejects(retain('preview',referenceInput),error);
  }
  await setBlocks([gallery,captionMarker,cover]);
  const referencePreview=await retain('preview',referenceInput);
  assert.equal(referencePreview.adaptedGalleries,1);
  assert.equal(referencePreview.omittedGalleryPhotos,1);
  assert.equal(referencePreview.omittedGalleryCaptions,1);
  assert.equal(referencePreview.adaptedLibraryCovers,1);
  const referenceArgs={...referenceInput,fingerprint:referencePreview.fingerprint,confirmed:true};
  await retain('reserve',referenceArgs);
  const referenceCopy=await retain('finalize',{...referenceArgs,receipts:[]});
  const {rows:[referenceSaved]}=await db.query('select draft from neo_private.campaign_editor_versions where source_id=$1',[referenceCopy.campaign_id]);
  assert.deepEqual(referenceSaved.draft.blocks,[
   {id:gallery.id,type:'product',ref:gallery.ref,text:'Produto sintético\n\nLegenda geral'},
   {id:cover.id,type:'document',ref:cover.ref,text:cover.text}
  ]);
  await setBlocks(blocks.map(({album_id,...block})=>block));
  const {fingerprint}=await retain('preview',input);
  const args={...input,fingerprint,confirmed:true};
  const {rows:[source]}=await db.query('select title from neo_private.campaigns where id=$1',[parent]);
  await db.query("update neo_private.campaigns set title='Nome alterado' where id=$1",[parent]);
  await assert.rejects(retain('reserve',args),{code:'42501'});
  await db.query('update neo_private.campaigns set title=$2 where id=$1',[parent,source.title]);
  const [reserved,replayed]=await Promise.all([retain('reserve',args),retain('reserve',args)]);
  assert.deepEqual(replayed,reserved);
  const {destination}=reserved.media[0];
  await assert.rejects(retain('finalize',{...args,receipts:[]}),{code:'22023'});
  const sha256='a'.repeat(64);
  const path=owner+'/'+destination.requestId+'.jpg';
  await db.query(`insert into neo_private.connect_ai_media_tickets values($1,$2,$3,'whatsapp',$4,$5,$6,0,'stored',now()+interval '1 hour','copy-v1','image/jpeg',$7,100,'fixture.jpg')`,[destination.requestId,owner,conn,destination.campaignId,destination.publicationId,photo,sha256]);
  await db.query(`insert into storage.objects values($1,'copy-v1','{"size":100,"mimetype":"image/jpeg"}','neo-campaign-images')`,[path]);
  const finish={...args,receipts:[{ticketId:destination.requestId,sha256,version:'copy-v1'}]};
  await assert.rejects(retain('finalize',{...finish,receipts:[{...finish.receipts[0],version:'wrong'}]}),{code:'55000'});
  await db.query('delete from storage.objects where name=$1',[path]);
  await assert.rejects(retain('finalize',finish),{code:'55000'});
  assert.equal((await db.query('select count(*)::int as n from neo_private.connect_ai_retained_media_pins')).rows[0].n,0);
  await db.query(`insert into storage.objects values($1,'copy-v1','{"size":100,"mimetype":"image/jpeg"}','neo-campaign-images')`,[path]);
  await db.query("update neo_private.campaign_app_publications set deleted_at=now() where id=$1",[pub]);
  await assert.rejects(retain('finalize',finish),{code:'40001'});
  await db.query("update neo_private.campaign_app_publications set deleted_at=null where id=$1",[pub]);
  await db.query("update neo_private.campaigns set title='Renomeada após reserva' where id=$1",[parent]);
  await assert.rejects(retain('finalize',finish),{code:'40001'});
  await db.query('update neo_private.campaigns set title=$2 where id=$1',[parent,source.title]);
  const [final,replayedFinal]=await Promise.all([retain('finalize',finish),retain('finalize',finish)]);
  assert.deepEqual(replayedFinal,final);
  const orphanInput={...input,requestId:id(66)};
  const orphanPreview=await retain('preview',orphanInput);
  const orphan=await retain('reserve',{...orphanInput,fingerprint:orphanPreview.fingerprint,confirmed:true});
  const unused=orphan.media[0].destination;
  const unusedPath=owner+'/'+unused.requestId+'.jpg';
  const findOrphans=async requestId=>(await db.query('select neo_private.connect_ai_retained_copy_orphans_v1($1,$2) v',[owner,requestId])).rows[0].v;
  await db.query(`insert into neo_private.connect_ai_media_tickets values($1,$2,$3,'whatsapp',$4,$5,$6,0,'stored',now()-interval '1 minute','unused-v1','image/jpeg',$7,100,'fixture.jpg')`,[unused.requestId,owner,conn,unused.campaignId,unused.publicationId,photo,sha256]);
  await db.query(`insert into storage.objects values($1,'unused-v1','{"size":100,"mimetype":"image/jpeg"}','neo-campaign-images')`,[unusedPath]);
  assert.deepEqual(await findOrphans(orphanInput.requestId),[]);
  await db.query("update neo_private.connect_ai_retained_copies set expires_at=now()-interval '1 minute' where request_id=$1",[orphanInput.requestId]);
  assert.deepEqual(await findOrphans(orphanInput.requestId),[{ticketId:unused.requestId,bucket:'neo-campaign-images',version:'unused-v1'}]);
  await db.query('insert into neo_private.campaign_wa_rich_messages values($1)',[unusedPath]);
  assert.deepEqual(await findOrphans(orphanInput.requestId),[]);
  assert.deepEqual(await findOrphans(input.requestId),[]);
  await assert.rejects(db.query('delete from storage.objects where name=$1',[path]),error=>['23503','23001'].includes(error.code));
  assert.equal((await db.query('select count(*)::int as n from neo_private.connect_ai_retained_media_pins')).rows[0].n,1);
  for(const change of ["name='moved.jpg'","bucket_id='neo-campaign-originals'","version='replaced'",
   "metadata=jsonb_set(metadata,'{size}','101')"]){
   await assert.rejects(db.query('update storage.objects set '+change+' where name=$1',[path]),
    /copy_retained_object_immutable/);
  }
  const {rows:[object]}=await db.query('select version,metadata from storage.objects where name=$1',[path]);
  assert.deepEqual(object,{version:'copy-v1',metadata:{size:100,mimetype:'image/jpeg'}});
  await db.query('delete from storage.objects where name=$1',[owner+'/'+ticket+'.jpg']);
  const {rows:[saved]}=await db.query("select revision,draft from neo_private.campaign_editor_versions where source_id=$1",[final.campaign_id]);
  assert.equal(saved.revision,1);
  assert.equal(saved.draft.blocks[0].media_path,path);
  assert.deepEqual(saved.draft.blocks.map(block=>block.type),['image','text','document']);
  await db.query('select neo_private.connect_ai_validate_rich_blocks($1,$2)',[owner,saved.draft.blocks]);
  const {rows:[queues]}=await db.query('select (select count(*) from neo_private.campaign_dispatch_batch)+(select count(*) from neo_private.campaign_wa_rich_batches)+(select count(*) from neo_private.campaign_app_official_batches) as n');
  assert.equal(Number(queues.n),0);
  const reverse={requestId:id(67),campaignId:final.campaign_id,channel:'whatsapp',
   revisions:{[destination.publicationId]:1}};
  const reversePreview=await retain('preview',reverse);
  const reverseArgs={...reverse,fingerprint:reversePreview.fingerprint,confirmed:true};
  const reversePlan=await retain('reserve',reverseArgs);
  const app=reversePlan.media[0].destination;
  const appPath=owner+'/'+app.requestId+'.jpg';
  await db.query(`insert into neo_private.connect_ai_media_tickets values($1,$2,$3,'app',$4,$5,$6,0,'stored',now()+interval '1 hour','app-v1','image/jpeg',$7,100,'fixture.jpg')`,
   [app.requestId,owner,conn,app.campaignId,app.publicationId,photo,sha256]);
  await db.query(`insert into storage.objects values($1,'app-v1','{"size":100,"mimetype":"image/jpeg"}','neo-campaign-images')`,[appPath]);
  const appCopy=await retain('finalize',{...reverseArgs,receipts:[{ticketId:app.requestId,sha256,version:'app-v1'}]});
  assert.equal(appCopy.channel,'app');
  await db.query('update neo_private.campaign_central_publications set deleted_at=now() where id=$1',[destination.publicationId]);
  assert.deepEqual(await retain('finalize',{...reverseArgs,receipts:[{ticketId:app.requestId,sha256,version:'app-v1'}]}),appCopy);
  const {rows:[appSaved]}=await db.query('select draft from neo_private.campaign_editor_versions where source_id=$1',[appCopy.campaign_id]);
  assert.deepEqual(appSaved.draft.blocks,saved.draft.blocks.map(block=>block.type==='image'?{...block,media_path:appPath}:block));
  await assert.rejects(db.query('delete from storage.objects where name=$1',[appPath]),error=>['23503','23001'].includes(error.code));
  await db.exec(sqlFile('connect-ai/central-20261201/retained-media-immutability.production.rollback.sql'));
  await db.exec(sqlFile('connect-ai/central-20261201/retained-media-protection.production.rollback.sql'));
  await db.query('delete from storage.objects where name=$1',[path]);
 }finally{await db.close();}
});
