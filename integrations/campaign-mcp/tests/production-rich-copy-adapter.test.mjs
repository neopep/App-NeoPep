import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createProductionRichCopy} from '../src/production-rich-copy-adapter.mjs';

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const principal = {environment:'production', ownerId:id(1), campaignAdmin:true,
 scopes:['campaigns:read','campaigns:drafts']};
const selection = {campaignId:id(2), sourceChannel:'app', targetChannel:'whatsapp'};

for (const [sourceChannel,targetChannel] of [['app','whatsapp'],['whatsapp','app']]) {
 test('copy delegates the exact channels and returns only a draft receipt',async()=>{
  const intent={...selection,sourceChannel,targetChannel};
  const copy=createProductionRichCopy({enabled:true,authorizeCurrent:async()=>true,
   nativePreview:async(_p,input)=>({...input,ownerId:principal.ownerId,previewId:id(3),
    incompatibilities:[],privatePath:'private'}),
   nativeCommit:async(_p,input)=>{
    assert.deepEqual(input,{...intent,previewId:id(3),requestId:id(4)});
    return {...input,ownerId:principal.ownerId,sourceCampaignId:intent.campaignId,
     campaignId:id(5),state:'draft',privatePath:'private'};
   }});
  assert.deepEqual(await copy(principal,{...intent,phase:'preview'}),{previewId:id(3),incompatibilities:[]});
  assert.deepEqual(await copy(principal,{...intent,phase:'commit',previewId:id(3),requestId:id(4)}),
   {campaignId:id(5),state:'draft'});
 });
}

test('copy denies authorization and rejects a receipt from another owner',async()=>{
 let authorized=false,calls=0;
 const copy=createProductionRichCopy({enabled:true,authorizeCurrent:async()=>authorized,
  nativePreview:async()=>null,nativeCommit:async()=>{calls++;return {ownerId:id(9)};}});
 const input={...selection,phase:'commit',previewId:id(3),requestId:id(4)};
 await assert.rejects(copy(principal,input),/FORBIDDEN/);
 assert.equal(calls,0);
 authorized=true;
 await assert.rejects(copy(principal,input),/COPY_NOT_CONFIRMED/);
 assert.equal(calls,1);
});
