import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createDraftWriter} from '../src/draft-writer.mjs';
import {prepareDraftAddition} from '../src/draft-plan.mjs';
import {productionProfile} from '../src/environments.mjs';
const id='11111111-1111-4111-8111-111111111111',pub='22222222-2222-4222-8222-222222222222',req='33333333-3333-4333-8333-333333333333',block='44444444-4444-4444-8444-444444444444';
const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
const item={publicationId:pub,requestId:req,title:'Material',blocks:[{id:block,text:'Texto sintético'}]};
test('candidata bloqueada por padrão, em produção e sem escopo',async()=>{
 let calls=0;const o={publishableKey:'fixture',sessionFor:async()=>{calls++;return 'token'}};
 await assert.rejects(createDraftWriter(o)(principal,'add_publications',{channel:'app',campaignId:id,items:[item]}),/FORBIDDEN/);
 await assert.rejects(createDraftWriter({...o,enabled:true})({...principal,scopes:['campaigns:read']},'add_publications',{channel:'app',campaignId:id,items:[item]}),/FORBIDDEN/);
 assert.throws(()=>createDraftWriter({...o,profile:productionProfile,enabled:true}),/TEST_ONLY/);assert.equal(calls,0);
});
test('adição prepara apenas rascunho sem destino e valida data',()=>{
 const op=prepareDraftAddition({channel:'app',campaignId:id,...item});
 assert.equal(op.p_action,'app_save');assert.equal(op.p_data.revision,0);assert.deepEqual(op.p_data.draft.groups,[]);
 assert.throws(()=>prepareDraftAddition({channel:'app',campaignId:id,...item,plannedLocal:'2027-02-30T10:00'}),/INVALID_DRAFT/);
 assert.throws(()=>prepareDraftAddition({channel:'app',campaignId:id,...item,blocks:[{...item.blocks[0],url:'https://example.invalid'}]}),/INVALID_DRAFT/);
});
test('edição preserva mídia/destinos e rejeita revisão antiga',async()=>{
 let calls=[];let draft=prepareDraftAddition({channel:'whatsapp',campaignId:id,...item}).p_data.draft;
 draft.groups=['destino-preservado'];draft.blocks.push({id:req,type:'image',media_path:'private/asset.jpg'});let revision=1;
 const write=createDraftWriter({enabled:true,publishableKey:'fixture',sessionFor:async()=> 'session',request:async(url,opts)=>{
  if(url.endsWith('/user'))return Response.json({id});const q=JSON.parse(opts.body);calls.push(q);
  if(q.p_action==='create')return Response.json({campaign_id:id});
  if(q.p_action==='get')return Response.json({campaign_id:id,title:'Material',deleted_at:null,publications:[{id:pub,editor_id:pub,revision,batches:[]}]});
  if(q.p_action==='load')return Response.json({editor_id:pub,channel:'whatsapp',revision,draft});
  if(q.p_action==='save'){revision=q.p_data.revision+1;draft=q.p_data.draft;return Response.json({revision});}
  throw Error('unexpected RPC');
 }});
 assert.equal((await write(principal,'create_campaign_draft',{channel:'whatsapp',title:'Material',requestId:req})).campaignId,id);
 const input={channel:'whatsapp',campaignId:id,items:[{publicationId:pub,requestId:req,revision:1,edits:[{id:block,text:'Novo'}]}]};
 assert.equal((await write(principal,'update_publications',input)).results[0].revision,2);assert.equal(draft.blocks[0].text,'Novo');assert.equal(draft.blocks[1].media_path,'private/asset.jpg');assert.deepEqual(draft.groups,['destino-preservado']);
 assert.equal((await write(principal,'update_publications',input)).results[0].error,'REVISION_CONFLICT');await assert.rejects(write(principal,'publish',{channel:'whatsapp'}),/INVALID_DRAFT/);assert.equal(calls.filter(q=>q.p_action==='save').length,1);
 const caption={channel:'whatsapp',campaignId:id,items:[{publicationId:pub,requestId:id,revision:2,mediaCaption:{blockId:req,mode:'separate',text:'*Bold* _itálico_ ~riscado~\n📷 https://example.invalid',separateBlockId:pub}}]};
 assert.equal((await write(principal,'update_publications',caption)).results[0].revision,3);
 assert.equal(draft.blocks[1].media_path,'private/asset.jpg');
 assert.equal(draft.blocks[1].text,'');
 assert.deepEqual(draft.blocks[2],{id:pub,type:'text',text:caption.items[0].mediaCaption.text});
});

test('native writer saves staged media only after trusted resolution; no resolver means no write',async()=>{
 const ticket='55555555-5555-4555-8555-555555555555';
 const media={...item,blocks:[{id:block,text:'*Legenda*',mediaTicketId:ticket}]};
 const input={channel:'whatsapp',campaignId:id,items:[media]};
 let saves=0;
 const opts={enabled:true,publishableKey:'fixture',sessionFor:async()=>'fixture',request:async(url,opts)=>{
  if(url.endsWith('/user'))return Response.json({id});
  const q=JSON.parse(opts.body);
  if(q.p_action==='get')return Response.json({campaign_id:id,deleted_at:null,publications:[]});
  assert.equal(q.p_action,'save');saves++;
  assert.equal(q.p_data.draft.blocks[0].media_path,id+'/'+ticket+'.jpg');
  assert.equal(q.p_data.draft.blocks[0].text,'*Legenda*');
  assert.deepEqual(q.p_data.draft.groups,[]);
  return Response.json({revision:1});
 }};
 await assert.rejects(createDraftWriter(opts)(principal,'add_publications',input),/INVALID_DRAFT/);
 const resolveMedia=async(p,t,target)=>({...target,requestId:t,ownerId:p.ownerId,connectionId:p.id,environment:'test',blockType:'image',bucket:'neo-campaign-images',path:id+'/'+ticket+'.jpg',size:100,mime:'image/jpeg',name:'fixture.jpg',limit:5242880,sha256:'a'.repeat(64),state:'stored_and_validated'});
 const writer=createDraftWriter({...opts,resolveMedia});
 assert.equal((await writer(principal,'add_publications',input)).results[0].status,'draft_saved_or_reused');
 const blocked=createDraftWriter({...opts,resolveMedia:async()=>{throw Error('MEDIA_NOT_VERIFIED');}});
 assert.equal((await blocked(principal,'add_publications',input)).results[0].error,'MEDIA_NOT_VERIFIED');
 assert.equal(saves,1);
});

test('composition with an authorized reference saves through the native revision contract',async()=>{
 const ref='55555555-5555-4555-8555-555555555555',newBlock='66666666-6666-4666-8666-666666666666';
 let saves=0,authorized=true;
 const draft=prepareDraftAddition({channel:'whatsapp',campaignId:id,...item}).p_data.draft;
 const writer=createDraftWriter({enabled:true,publishableKey:'fixture',sessionFor:async()=>'fixture',request:async(url,opts)=>{
  if(url.endsWith('/user'))return Response.json({id});
  const q=JSON.parse(opts.body);
  if(url.endsWith('/neo_campaign_editor_v1')){
   assert.equal(q.p_data.kind,'document');return Response.json(authorized?[{id:ref,label:'Material fictício',media_path:'private/path'}]:[]);
  }
  if(url.endsWith('/neo_library'))return Response.json(authorized?{material:{id:ref}}:{});
  if(q.p_action==='get')return Response.json({campaign_id:id,deleted_at:null,publications:[{id:pub,revision:1,batches:[]}]});
  if(q.p_action==='load')return Response.json({editor_id:pub,channel:'whatsapp',revision:1,draft});
  assert.equal(q.p_action,'save');saves++;
  assert.equal(q.p_data.request_id,req);
  assert.equal(q.p_data.revision,1);
  assert.deepEqual(q.p_data.draft.blocks[0],{id:newBlock,type:'document',ref,label:'Material fictício',text:'Leia este material'});
  return Response.json({revision:2});
 }});
 const input={channel:'whatsapp',campaignId:id,items:[{publicationId:pub,requestId:req,revision:1,
  composition:{orderedIds:[newBlock,block],references:[{blockId:newBlock,id:ref,type:'document',search:'fictício',caption:' Leia este material '}]}}]};
 assert.equal((await writer(principal,'update_publications',input)).results[0].revision,2);
 authorized=false;
 assert.equal((await writer(principal,'update_publications',input)).results[0].error,'REFERENCE_UNAVAILABLE');
 assert.equal(saves,1);
});

test('App settings save a pop-up revision without changing the stored audience or enabling push',async()=>{
 const draft=prepareDraftAddition({channel:'app',campaignId:id,...item}).p_data.draft;
 draft.app_settings={audience:'segment',targets:['recent'],popup_enabled:true,push_requested:false,
  priority:0,frequency_hours:24,max_views:1,weekdays:[1],opens_at:'08:00',closes_at:'17:00'};
 let saves=0;
 const writer=createDraftWriter({enabled:true,publishableKey:'fixture',sessionFor:async()=>'fixture',request:async(url,opts)=>{
  if(url.endsWith('/user'))return Response.json({id});
  const q=JSON.parse(opts.body);
  if(q.p_action==='app_get')return Response.json({campaign_id:id,deleted_at:null,publications:[{id:pub,revision:1,batches:[]}]});
  if(q.p_action==='app_load')return Response.json({editor_id:pub,channel:'app',revision:1,draft});
  assert.equal(q.p_action,'app_save');saves++;
  assert.deepEqual(q.p_data.draft.app_settings,{ends_local:'',...draft.app_settings,priority:10});
  return Response.json({revision:2});
 }});
 const args={channel:'app',campaignId:id,items:[{publicationId:pub,requestId:req,revision:1,appSettings:{priority:10}}]};
 assert.equal((await writer(principal,'update_publications',args)).results[0].revision,2);
 args.items[0].appSettings.push_requested=true;
 await assert.rejects(writer(principal,'update_publications',args),/INVALID_DRAFT/);
 assert.equal(saves,1);
});

test('native draft writer revalidates destination selectors and saves gallery captions through product_save',async()=>{
 const {destinationSelector}=await import('../src/destination-catalog.mjs');
 const nativeId='connection:private-group';
 const selector=await destinationSelector('test',id,nativeId);
 const gallery=Array.from({length:12},(_,i)=>'catalog/'+i+'.jpg');
 const draft=prepareDraftAddition({channel:'whatsapp',campaignId:id,...item}).p_data.draft;
 const saves=[];
 let state='eligible',offer=null;
 const writer=createDraftWriter({enabled:true,publishableKey:'fixture',sessionFor:async()=>'fixture',request:async(url,opts)=>{
  if(url.endsWith('/user'))return Response.json({id});
  const q=JSON.parse(opts.body);
  if(url.endsWith('/neo_campaign_wa_sync'))return Response.json([{id:nativeId,state}]);
  if(url.endsWith('/neo_campaign_product_draft_v1'))return Response.json({id,offer,gallery,price_cents:200});
  if(q.p_action==='get')return Response.json({campaign_id:id,deleted_at:null,publications:[{id:pub,revision:1,batches:[]}]});
  if(q.p_action==='load')return Response.json({editor_id:pub,channel:'whatsapp',revision:1,draft});
  saves.push(q);return Response.json({revision:2});
 }});
 const update=async fields=>(await writer(principal,'update_publications',{channel:'whatsapp',campaignId:id,
  items:[{publicationId:pub,requestId:req,revision:1,...fields}]})).results[0];
 assert.equal((await update({destinations:[selector]})).revision,2);
 assert.deepEqual(saves[0].p_data.draft.groups,[nativeId]);
 state='stale';
 assert.equal((await update({destinations:[selector]})).error,'DESTINATION_UNAVAILABLE');
 const productGallery={blockId:pub,productId:id,photos:gallery.map((_,index)=>({index,caption:'  Foto '+index+'  '}))};
 assert.equal((await update({productGallery})).revision,2);
 assert.equal(saves[1].p_action,'product_save');
 assert.equal(saves[1].p_data.draft.blocks[1].product_media.length,12);
 assert.deepEqual(saves[1].p_data.draft.blocks[1].product_media[0],{source:'gallery',path:gallery[0],caption:'Foto 0'});
 offer={price_cents:100};
 assert.equal((await update({productGallery})).error,'REFERENCE_UNAVAILABLE');
 assert.equal(saves.length,2);
 offer={price_cents:100,original_price_cents:200,valid_until:null};
 const artId='aaaaaaaa-0000-0000-0000-000000000000';
 const art={source:'custom',id:artId,path:id+'/'+artId+'.jpg',wa_copy_ready:true,caption:'Arte',
  offer_snapshot:{...offer}};
 draft.blocks.push({...saves[1].p_data.draft.blocks[1],product_media:[art]});
 const generalCaption={id:'01432002-0000-0000-0000-000000000000',text:' Geral '};
 const settings={...productGallery,photos:[{index:0},{existingIndex:0}],generalCaption};
 assert.equal((await update({productGallery:settings})).revision,2);
 assert.deepEqual(saves[2].p_data.draft.blocks[1].product_media[1],art);
 assert.deepEqual(saves[2].p_data.draft.blocks[2],{...generalCaption,type:'text',text:'Geral'});
 offer.price_cents=110;
 assert.equal((await update({productGallery:settings})).error,'REFERENCE_UNAVAILABLE');
 assert.equal((await update({productGallery:{...settings,photos:[{index:0}]}})).revision,2);
 assert.deepEqual(saves[3].p_data.draft.blocks[1].product_media[0],{source:'gallery',path:gallery[0],caption:''});
});


test('App draft switches audiences using the native plan catalog and supported segments',async()=>{
 const draft=prepareDraftAddition({channel:'app',campaignId:id,...item}).p_data.draft;
 const settings=[];
 let planReads=0,selectedEnabled=false;
 const writer=createDraftWriter({enabled:true,publishableKey:'fixture',sessionFor:async()=>'fixture',request:async(url,opts)=>{
  if(url.endsWith('/user'))return Response.json({id});
  const q=JSON.parse(opts.body);
  if(url.endsWith('/neo_campaign_app_report_014')){assert.equal(q.p_action,'plans');planReads++;return Response.json(['premium']);}
  if(url.endsWith('/neo_campaign_test_admin_v1')){
   assert.deepEqual(q,{p_action:'diagnostics',p_data:{users:[id]}});
   return Response.json({destinations:selectedEnabled?1:0,audience_key:'0'.repeat(32)});
  }
  if(q.p_action==='app_get')return Response.json({campaign_id:id,deleted_at:null,publications:[{id:pub,revision:1,batches:[]}]});
  if(q.p_action==='app_load')return Response.json({editor_id:pub,channel:'app',revision:1,draft});
  assert.equal(q.p_action,'app_save');settings.push(q.p_data.draft.app_settings);
  return Response.json({revision:2});
 }});
 const update=async (audience,targets)=>(await writer(principal,'update_publications',{channel:'app',campaignId:id,
  items:[{publicationId:pub,requestId:req,revision:1,appSettings:{audience,targets}}]})).results[0];
 assert.equal((await update('plan',['premium'])).revision,2);
 assert.equal((await update('plan',['inventado'])).error,'INVALID_APP_SETTINGS');
 assert.equal((await update('segment',['community'])).revision,2);
 assert.equal((await update('segment',['inventado'])).error,'INVALID_APP_SETTINGS');
 assert.equal((await update('all',[])).revision,2);
 assert.equal((await update('users',[id])).error,'INVALID_APP_SETTINGS');
 assert.equal((await update('users',[id,id])).error,'INVALID_APP_SETTINGS');
 selectedEnabled=true;
 assert.equal((await update('users',[id])).revision,2);
 assert.equal(planReads,2);
 assert.deepEqual(settings.map(({audience,targets})=>[audience,targets]),[
  ['plan',['premium']],['segment',['community']],['all',[]],['users',[id]]
 ]);
 assert.ok(settings.every(x=>x.popup_enabled&&!x.push_requested));
 draft.app_settings=settings.at(-1);
 const updatePopup=async ()=>(await writer(principal,'update_publications',{channel:'app',campaignId:id,
  items:[{publicationId:pub,requestId:req,revision:1,appSettings:{max_views:3}}]})).results[0];
 assert.equal((await updatePopup()).revision,2);
 assert.deepEqual(settings.at(-1).targets,[id]);
 assert.equal(settings.at(-1).max_views,3);
 selectedEnabled=false;
 assert.equal((await updatePopup()).error,'INVALID_APP_SETTINGS');

});
