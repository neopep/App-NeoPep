import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {productionProfile,testProfile} from '../src/environments.mjs';
import {createPrivateMediaTransfer} from '../src/media-validator.mjs';
import {prepareStagedDraftAddition} from '../src/staged-draft-media.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const principal={environment:'production',id:id(1),ownerId:id(2),campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
const bytes=Uint8Array.of(255,216,255,255,217);
const sha256=createHash('sha256').update(bytes).digest('hex');
const target={channel:'whatsapp',campaignId:id(3),publicationId:id(4),revision:0};
const jpeg={...target,blockId:id(5),requestId:id(5),mime:'image/jpeg',name:'ficticio.jpg',size:bytes.length};

test('Production JPEG requires its private validator and keeps storage and tickets in Production',async()=>{
 let row,stored,writes=0,version='synthetic-1',valid=true;
 const env={NEO_CONNECT_AI_ENABLED:'1',NEO_CONNECT_AI_DRAFTS:'1',NEO_CONNECT_AI_MEDIA:'1',
  NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY:'fixture',NEO_CONNECT_AI_PRODUCTION_JPEG:'1',
  NEO_CONNECT_AI_PRODUCTION_VALIDATOR_SECRET:'a'.repeat(64),PRODUCTION_PRIVATE_VALIDATOR:{fetch:async req=>{
   assert.deepEqual(new Uint8Array(await req.arrayBuffer()),bytes);
   return Response.json({policy:'neopep-media-validation-v1',mime:jpeg.mime,size:bytes.length,sha256,
    valid,fullParse:true,contentSafety:true});
  }}};
 const opts={profile:productionProfile,env,enableDrafts:true,authorizeCurrent:async()=>true,
  sessionFor:async()=> 'fixture',call:async(route,{id:connectionId,ownerId,ticketId,action,data})=>{
   assert.equal(route,'media/ticket');
   assert.equal(ownerId,principal.ownerId);
   if(action==='issue')row={...data,requestId:ticketId,ticketId,connectionId,ownerId,bucket:'neo-campaign-images',
    path:ownerId+'/'+ticketId+'.jpg',blockType:'image',state:'issued',expiresAt:new Date(Date.now()+60000).toISOString()};
   if(action==='claim')row={...row,state:'uploading',leaseId:id(7)};
   if(action==='observe')return {...row,storageVersion:version};
   if(action==='finish')row={...row,state:data.state,sha256:data.sha256,storageVersion:version};
   if(action==='inspect'&&row.state==='stored'&&row.storageVersion!==version)throw Error('MEDIA_NOT_VERIFIED');
   return structuredClone(row);
  },request:async(url,opts)=>{
   assert.equal(new URL(url).origin,productionProfile.supabaseOrigin);
   if(url.endsWith('/auth/v1/user'))return Response.json({id:principal.ownerId});
   if(opts.method==='POST'){assert.equal(opts.headers['x-upsert'],'false');writes++;stored=new Uint8Array(opts.body);return Response.json({});}
   return new Response(stored);
  }};
 assert.equal(createPrivateMediaTransfer({...opts,env:{...env,NEO_CONNECT_AI_PRODUCTION_JPEG:'0'}}),undefined);
 assert.equal(createPrivateMediaTransfer({...opts,env:{...env,PRIVATE_VALIDATOR:env.PRODUCTION_PRIVATE_VALIDATOR,PRODUCTION_PRIVATE_VALIDATOR:null}}),undefined);
 assert.equal(createPrivateMediaTransfer({...opts,profile:{...productionProfile,supabaseOrigin:testProfile.supabaseOrigin}}),undefined);
 const transfer=createPrivateMediaTransfer(opts);
 await assert.rejects(transfer.issue({...principal,environment:'test'},jpeg),/FORBIDDEN/);
 await assert.rejects(transfer.issue(principal,{...jpeg,mime:'video/mp4'}),/INVALID_MEDIA/);
 await assert.rejects(transfer.issue(principal,{...jpeg,mime:'application/pdf'}),/INVALID_MEDIA/);
 await assert.rejects(transfer.issue(principal,{...jpeg,channel:'app'}),/INVALID_MEDIA/);
 await assert.rejects(transfer.issue(principal,{...jpeg,size:1048577}),/INVALID_MEDIA/);
 await transfer.issue(principal,jpeg);
 valid=false;
 await assert.rejects(transfer.upload(principal,jpeg.requestId,bytes,jpeg.mime),/INVALID_MEDIA/);
 assert.equal(writes,0);
 valid=true;
 const receipt=await transfer.upload(principal,jpeg.requestId,bytes,jpeg.mime);
 assert.equal(receipt.sha256,sha256);
 assert.equal(receipt.path,undefined);
 assert.equal(receipt.storageVersion,undefined);
 assert.equal((await transfer.resolve(principal,jpeg.requestId,jpeg)).storageVersion,version);
 version='synthetic-2';
 await assert.rejects(transfer.resolve(principal,jpeg.requestId,jpeg),/MEDIA_NOT_VERIFIED/);
 assert.equal(writes,1);
});

test('Production draft composition preserves photos, album order and separate text under canonical receipts',async()=>{
 const albumId=id(8),textId=id(9);
 const {revision,...addition}=target;
 const input={...addition,requestId:id(10),title:'Sintético',blocks:[
  {id:id(5),mediaTicketId:id(5),albumId,text:'Legenda da primeira foto'},
  {id:id(6),mediaTicketId:id(6),albumId,text:''},
  {id:textId,text:'Texto separado'}
 ]};
 const resolve=async(p,ticket,binding)=>({
  ...binding,environment:'production',ownerId:p.ownerId,connectionId:p.id,requestId:ticket,
  bucket:'neo-campaign-images',path:p.ownerId+'/'+ticket+'.jpg',blockType:'image',limit:1048576,
  mime:'image/jpeg',name:'ficticio.jpg',size:bytes.length,sha256,storageVersion:'synthetic-1',state:'stored_and_validated'
 });
 await assert.rejects(prepareStagedDraftAddition(principal,input,resolve),/MEDIA_NOT_VERIFIED/);
 const draft=(await prepareStagedDraftAddition(principal,input,resolve,'production')).p_data.draft;
 assert.deepEqual(draft.blocks.map(({id,type,text,album_id})=>[id,type,text,album_id]),[
  [id(5),'image','Legenda da primeira foto',albumId],[id(6),'image','',albumId],[textId,'text','Texto separado',undefined]
 ]);
 await assert.rejects(prepareStagedDraftAddition(principal,input,async(...args)=>({...await resolve(...args),storageVersion:null}),'production'),/MEDIA_NOT_VERIFIED/);
});

test('Production draft combines ordered JPEGs, native caption marker and authorized references',async()=>{
 const {prepareProductionRichDraft}=await import('../src/production-rich-draft.mjs');
 const marker='01432001-0000-4000-8000-000000000001',albumId=id(8),material=id(12),product=id(13);
 const {revision,...addition}=target;
 const input={...addition,requestId:id(10),title:'Sintético',blocks:[
  {id:id(5),mediaTicketId:id(5),albumId,text:'Individual'},
  {id:id(6),mediaTicketId:id(6),albumId,text:''},
  {id:marker,text:'Geral'},
  {id:id(11),text:'Legenda',reference:{id:material,type:'document',search:'Fictício'}},
  {id:id(14),text:'',reference:{id:product,type:'product',search:'Fictício'}}
 ]};
 let authorized=true;
 const services={
  resolveMedia:async(p,ticket,binding)=>({
   ...binding,environment:'production',ownerId:p.ownerId,connectionId:p.id,requestId:ticket,
   bucket:'neo-campaign-images',path:p.ownerId+'/'+ticket+'.jpg',blockType:'image',limit:1048576,
   mime:'image/jpeg',name:'ficticio.jpg',size:bytes.length,sha256,storageVersion:'synthetic-1',state:'stored_and_validated'
  }),
  rpc:async(name,args)=>{
   if(name==='neo_library')return authorized?{material:{id:material}}:null;
   assert.equal(name,'neo_campaign_editor_v1');
   return args.p_data.kind==='document'?[{id:material,label:'Documento fictício'}]:[{id:product,label:'Produto fictício'}];
  }
 };
 const {p_data:{draft}}=await prepareProductionRichDraft(principal,input,services);
 assert.deepEqual(draft.blocks.map(({type,text,ref})=>[type,text,ref]),[
  ['image','Individual',undefined],['image','',undefined],['text','Geral',undefined],
  ['document','Legenda',material],['product','',product]
 ]);
 assert.equal(draft.blocks[2].id,marker);
 authorized=false;
 await assert.rejects(prepareProductionRichDraft(principal,input,services),/REFERENCE_UNAVAILABLE/);
});

test('Production JPEG writer forwards only the ticket and attempts one native mutation per call',async()=>{
 const {createProductionJpegWriter}=await import('../src/production-rich-draft.mjs');
 let status=200,writes=0;
 const writer=createProductionJpegWriter({enabled:true,publishableKey:'fixture',sessionFor:async()=> 'fixture',
  request:async(url,opts)=>{
   assert.equal(new URL(url).origin,productionProfile.supabaseOrigin);
   assert.equal(opts.redirect,'manual');
   if(url.endsWith('/auth/v1/user'))return Response.json({id:principal.ownerId});
   writes++;
   assert.ok(url.endsWith('/rest/v1/rpc/neo_connect_ai_jpeg_draft_v1'));
   const args=JSON.parse(opts.body);
   assert.equal(args.p_connection_id,principal.id);
   assert.deepEqual(args.p_data.draft.blocks,[{id:jpeg.blockId,type:'image',text:'Legenda',ticket_id:jpeg.requestId}]);
   return status===200?Response.json({revision:2}):Response.json({code:'40001'},{status});
  }});
 assert.equal(createProductionJpegWriter(),undefined);
 const operation={p_action:'save',p_data:{revision:1,draft:{blocks:[
  {id:jpeg.blockId,type:'image',text:'Legenda',media_path:'private-placeholder'}
 ]}}};
 const binding=new Map([[jpeg.blockId,jpeg.requestId]]);
 assert.deepEqual(await writer(principal,operation,binding),{revision:2});
 status=409;
 await assert.rejects(writer(principal,operation,binding),/REVISION_CONFLICT/);
 await assert.rejects(writer({...principal,environment:'test'},operation,binding),/FORBIDDEN/);
 assert.equal(writes,2);
});

test('Production commercial composition uses the authorized current offer and native editable gallery',async()=>{
 const {prepareProductionCommercialDraft}=await import('../src/commercial-draft-plan.mjs');
 const productId=id(42),blockId=id(43);
 const current={ownerId:principal.ownerId,channel:'whatsapp',status:'draft',revision:2,draft:{blocks:[]}};
 const selection={productId,blockId,photos:[{index:1,caption:' Segunda '},{index:0}],
  generalCaption:{id:'01432001-0000-4000-8000-000000000001',text:'Geral'}};
 let calls=0,expired=false;
 const rpc=async(name,args)=>{
  calls++;
  assert.equal(name,'neo_campaign_product_draft_v1');
  assert.deepEqual(args,{p_action:'get',p_data:{id:productId}});
  return {id:productId,gallery:['fixture/one.jpg','fixture/two.jpg'],price_cents:200,
   offer:{price_cents:100,original_price_cents:200,valid_until:expired?'2000-01-01T00:00:00Z':null}};
 };
 const draft=await prepareProductionCommercialDraft(principal,current,selection,rpc);
 assert.deepEqual(draft.blocks[0].product_media,[
  {source:'gallery',path:'fixture/two.jpg',caption:'Segunda'},{source:'gallery',path:'fixture/one.jpg',caption:''}
 ]);
 assert.equal(draft.blocks[0].ref,productId);
 assert.equal(draft.blocks[1].id,selection.generalCaption.id);
 assert.equal(draft.blocks[0].price_cents,undefined);
 await assert.rejects(prepareProductionCommercialDraft(principal,{...current,ownerId:id(99)},selection,rpc),/INVALID_DRAFT/);
 assert.equal(calls,1);
 expired=true;
 await assert.rejects(prepareProductionCommercialDraft(principal,current,selection,rpc),/REFERENCE_UNAVAILABLE/);
});

test('Production media edits preserve native album IDs and move captions using the latest manual revision',async()=>{
 const {prepareProductionMediaEdit}=await import('../src/production-rich-draft.mjs');
 const first=id(5),second=id(6),albumId=id(8),requestId=id(9);
 const context={campaignId:target.campaignId,publicationId:target.publicationId,revision:3};
 const current={...context,channel:'whatsapp',status:'draft',draft:{blocks:[
  {id:first,type:'image',album_id:albumId,text:'Manual',media_path:'fixture/first.jpg'},
  {id:second,type:'image',album_id:albumId,text:'',media_path:'fixture/second.jpg'}
 ]}};
 const edit={...context,current,requestId,albumEdit:{albumId,items:[{id:second,text:'Nova'},{id:first,text:''}]}};
 const result=prepareProductionMediaEdit(edit);
 assert.deepEqual(result.p_data.draft.blocks.map(({id,media_path,text})=>[id,media_path,text]),
  [[second,'fixture/second.jpg','Nova'],[first,'fixture/first.jpg','']]);
 assert.throws(()=>prepareProductionMediaEdit({...edit,revision:2}),/INVALID_DRAFT/);
});

test('commercial writer saves the native product revision and never republishes when preview fails',async()=>{
 const {createProductionCommercialWriter}=await import('../src/commercial-draft-plan.mjs');
 const product=id(60),publicationId=target.publicationId,campaignId=target.campaignId;
 const calls=[];
 let authorized=true,revokedOnLookup=false;
 const writer=createProductionCommercialWriter({enabled:true,authorizeCurrent:async()=>authorized,rpcFor:async()=>async(name,args)=>{
  calls.push(args.p_action);
  if(name==='neo_campaign_product_draft_v1'){
   if(revokedOnLookup)authorized=false;
   return {id:product,gallery:['fixture/one.jpg'],price_cents:200,offer:{price_cents:100,original_price_cents:200}};
  }
  assert.equal(name,'neo_campaign_central_v1');
  if(args.p_action==='get')return {campaign_id:campaignId,deleted_at:null,publications:[{id:publicationId,revision:1,batches:[]}]};
  if(args.p_action==='load')return {channel:'whatsapp',revision:1,editor_id:publicationId,draft:{blocks:[]}};
  if(args.p_action==='product_save'){
   assert.equal(args.p_data.revision,1);
   assert.equal(args.p_data.draft.blocks[0].ref,product);
   return {revision:2};
  }
  if(args.p_action==='product_preview')throw Error('temporary');
  assert.fail('unexpected action');
 }});
 const input={campaignId,publicationId,revision:1,requestId:id(61),selection:{productId:product,blockId:id(62),photos:[{index:0}]}};
 assert.deepEqual(await writer(principal,input),{revision:2,preview:'unavailable'});
 assert.deepEqual(calls,['get','load','get','product_save','product_preview']);
 await assert.rejects(writer(principal,{...input,revision:2}),/REVISION_CONFLICT/);
 revokedOnLookup=true;
 await assert.rejects(writer(principal,input),/FORBIDDEN/);
 assert.equal(calls.filter(action=>action==='product_save').length,1);
});

test('MCP integration seam uses the owner-checked native load and refuses revocation before editing',async()=>{
 const {createProductionMediaOperations}=await import('../src/production-media-mcp-adapter.mjs');
 const publicationId=target.publicationId,campaignId=target.campaignId;
 const input={campaignId,publicationId,requestId:id(70),revision:1,
  mediaCaption:{blockId:id(71),mode:'none'}};
 let revoked=false,revokeDuringLoad=false,writes=0;
 const ops=createProductionMediaOperations({enabled:true,authorizeCurrent:async()=>!revoked,
  resolveMedia:async()=>assert.fail('unexpected upload'),rpcFor:async()=>assert.fail('unexpected catalog'),
  loadDraft:async()=>{
   if(revokeDuringLoad)revoked=true;
   return {campaignId,publicationId,ownerId:principal.ownerId,channel:'whatsapp',revision:1,status:'draft',
    draft:{blocks:[{id:id(71),type:'image',text:'Manual',media_path:'unchanged'}]}};
  },writeMedia:async(_principal,operation,tickets)=>{
   writes++;
   assert.equal(tickets.size,0);
   assert.equal(operation.p_data.draft.blocks[0].media_path,'unchanged');
   assert.equal(operation.p_data.draft.blocks[0].text,'');
   return {revision:2};
  },writeCommercial:async()=>assert.fail('unexpected commercial write')
 });
 assert.deepEqual(await ops.edit(principal,input),{revision:2});
 revokeDuringLoad=true;
 await assert.rejects(ops.edit(principal,input),/FORBIDDEN/);
 assert.equal(writes,1);
});

test('App tickets stay off by default and require both dedicated Production scopes',async()=>{
 const {stagedPlan}=await import('../src/media-transfer.mjs');
 const input={...jpeg,channel:'app'};
 const media={...principal,scopes:[...principal.scopes,'campaigns:media']};
 assert.throws(()=>stagedPlan(media,input,'production',true),/INVALID_MEDIA/);
 assert.throws(()=>stagedPlan(media,input,'production',true,true),/FORBIDDEN/);
 const both={...media,scopes:[...media.scopes,'campaigns:app-drafts']};
 assert.equal(stagedPlan(both,input,'production',true,true).channel,'app');
 assert.equal(stagedPlan(both,{...input,mime:'application/pdf',name:'sintetico.pdf',size:100},'production',true,true).bucket,'neo-campaign-originals');
 assert.throws(()=>stagedPlan(both,{...input,mime:'video/mp4',name:'sintetico.mp4',size:5242881},'production',true,true),/INVALID_MEDIA/);
});
