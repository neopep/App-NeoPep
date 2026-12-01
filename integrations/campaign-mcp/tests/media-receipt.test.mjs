import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {planUpload,inspectUpload} from '../src/media-plan.mjs';
import {verifyStagedReceipt} from '../src/media-receipt.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const p={id:id(1),ownerId:id(2),environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
const target={channel:'whatsapp',campaignId:id(3),publicationId:id(4),blockId:id(5),revision:0};
const ticket=id(6);
const {channel,...binding}=target;
const args={...binding,requestId:ticket,mime:'image/jpeg',size:5,name:'fixture.jpg'};
const bytes=new Uint8Array([255,216,255,255,217]);
const receipt={...planUpload(p,args),channel,state:'stored_and_validated',sha256:createHash('sha256').update(bytes).digest('hex')};
test('real SHA-256 agrees with Node crypto; canonical receipt accepted',async()=>{
 const plan=verifyStagedReceipt(p,receipt,ticket,target);
 assert.equal(plan.path,p.ownerId+'/'+ticket+'.jpg');
 assert.equal((await inspectUpload(plan,bytes,args.mime)).sha256,receipt.sha256);
});
test('reject malformed or mismatched receipts before binding',()=>{
 for(const bad of [{sha256:undefined},{sha256:'f'.repeat(63)},{bucket:'wrong'},{path:'https://example.invalid/a.jpg'},{mime:'video/mp4'},{size:0},{size:1048577},{name:'../bad.jpg'},{blockType:'file'},{environment:'production'},{ownerId:id(99)},{publicationId:id(99)},{requestId:id(99)},{limit:999}]){
  assert.throws(()=>verifyStagedReceipt(p,{...receipt,...bad},ticket,target),/MEDIA_NOT_VERIFIED/);
 }
 assert.throws(()=>verifyStagedReceipt({...p,scopes:['campaigns:drafts']},receipt,ticket,target),/MEDIA_NOT_VERIFIED/);
});
test('prototype names and nonstring MIME are rejected',()=>{
 for(const mime of ['constructor','toString','__proto__',{},['image/jpeg']]){
  assert.throws(()=>planUpload(p,{...args,mime}),/INVALID_MEDIA/);
 }
});
test('PDF and MP4 receipts preserve canonical original bucket and size limit',()=>{
 for(const [mime,ext] of [['application/pdf','pdf'],['video/mp4','mp4']]){
  const native={...planUpload(p,{...args,mime,name:'fixture.'+ext,size:5242880}),channel,state:'stored_and_validated',sha256:receipt.sha256};
  assert.equal(verifyStagedReceipt(p,native,ticket,target).bucket,'neo-campaign-originals');
  assert.throws(()=>verifyStagedReceipt(p,{...native,size:5242881},ticket,target),/MEDIA_NOT_VERIFIED/);
 }
});
