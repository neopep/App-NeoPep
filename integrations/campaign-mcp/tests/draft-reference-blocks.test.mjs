import test from 'node:test';
import assert from 'node:assert/strict';
import {splitReferenceAddition,bindReferenceAddition,resolveReferenceBlock} from '../src/draft-reference-blocks.mjs';
import {prepareDraftAddition} from '../src/draft-plan.mjs';
import {createDraftWriter} from '../src/draft-writer.mjs';
import {validateJobPayload} from '../src/draft-job-runner.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const p={id:id(1),ownerId:id(2),environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
const item={publicationId:id(3),requestId:id(4),title:'Teste fictício',blocks:[
 {id:id(5),text:'Texto inicial'},
 {id:id(6),text:' Material ',reference:{type:'document',id:id(7),search:'Material'}},
 {id:id(8),text:'',reference:{type:'product',id:id(9),search:'Produto'}}]};
const args={channel:'whatsapp',campaignId:id(10),items:[item]};
const fixture=async(endpoint,body)=>endpoint==='neo_library'?{material:{id:id(7),body:'private'}}:[{id:body.p_data.kind==='document'?id(7):id(9),label:'Rótulo nativo',price_cents:900,media_path:'private'}];
test('mixed reference addition uses native order and only authorized fields',async()=>{
 const {input,references}=splitReferenceAddition({channel:args.channel,campaignId:args.campaignId,...item});
 const op=await bindReferenceAddition(prepareDraftAddition(input),references,fixture);
 assert.deepEqual(op.p_data.draft.blocks,[
 {id:id(5),type:'text',text:'Texto inicial'},
 {id:id(6),type:'document',ref:id(7),text:'Material',label:'Rótulo nativo'},
 {id:id(8),type:'product',ref:id(9),text:'',label:'Rótulo nativo'}]);
 assert.deepEqual(op.p_data.draft.groups,[]);
 assert.equal(op.p_data.draft.planned_local,'');
 assert.deepEqual(validateJobPayload(p,{jobId:id(11),...args}).items,[item]);
});
test('withdrawn references and injected links never become native blocks',async()=>{
 const {references}=splitReferenceAddition({channel:'whatsapp',...item});
 await assert.rejects(resolveReferenceBlock(references[0],async()=>[]),/REFERENCE_UNAVAILABLE/);
 await assert.rejects(resolveReferenceBlock(references[0],async(endpoint,body)=>endpoint==='neo_library'?{}:fixture(endpoint,body)),/REFERENCE_UNAVAILABLE/);
 for(const bad of [{...item.blocks[1],text:'https://private.invalid'},{...item.blocks[1],reference:{...item.blocks[1].reference,price:10}},{...item.blocks[1],media_path:'private'}]){
  assert.throws(()=>splitReferenceAddition({channel:'whatsapp',blocks:[bad]}),/INVALID_DRAFT|INVALID_CAPTION/);
 }
 assert.throws(()=>splitReferenceAddition({channel:'app',...item}),/INVALID_DRAFT/);
});
test('writer saves references in one native draft or returns not confirmed',async()=>{
 let saves=0,allow=true;
 const write=createDraftWriter({enabled:true,publishableKey:'fixture',sessionFor:async()=>'fixture',request:async(url,opt)=>{
  if(url.endsWith('/user'))return Response.json({id:p.ownerId});
  const q=JSON.parse(opt.body);
  if(url.endsWith('/neo_campaign_editor_v1'))return Response.json(allow?await fixture('catalog',q):[]);
  if(url.endsWith('/neo_library'))return Response.json(await fixture('neo_library',q));
  if(q.p_action==='get')return Response.json({campaign_id:args.campaignId,deleted_at:null,publications:[]});
  assert.equal(q.p_action,'save');saves++;
  assert.deepEqual(q.p_data.draft.blocks.map(b=>b.type),['text','document','product']);
  return Response.json({revision:1});
 }});
 assert.equal((await write(p,'add_publications',args)).results[0].revision,1);
 allow=false;
 assert.equal((await write(p,'add_publications',args)).results[0].error,'REFERENCE_UNAVAILABLE');
 assert.equal(saves,1);
});
