import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMediaValidator,createPrivateMediaTransfer} from '../src/media-validator.mjs';
import {testProfile} from '../src/environments.mjs';
const bytes=new Uint8Array([255,216,255,255,217]);
const plan={environment:'test',mime:'image/jpeg',size:bytes.length};
const secret='a'.repeat(64);
const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
const valid={policy:'neopep-media-validation-v1',valid:true,mime:plan.mime,size:bytes.length,sha256,fullParse:true,contentSafety:true};
test('VPC request uses fixed private destination, exact bytes, auth and manual redirects',async()=>{
 const f=createMediaValidator({fetch:async req=>{
  assert.equal(req.url,'http://127.0.0.1:8788/validate');
  assert.equal(req.method,'POST');assert.equal(req.redirect,'manual');
  assert.equal(req.headers.get('authorization'),'Bearer '+secret);
  assert.equal(req.headers.get('x-neo-validation-policy'),valid.policy);
  assert.equal(req.headers.get('content-type'),plan.mime);
  assert.deepEqual(new Uint8Array(await req.arrayBuffer()),bytes);
  return Response.json(valid);
 }},secret);
 assert.equal(await f(plan,bytes),true);
 for(const p of [{...plan,environment:'production'},{...plan,mime:'video/quicktime'},{...plan,size:1}])assert.equal(await f(p,bytes),false);
 assert.equal(await f({...plan,size:1048577},new Uint8Array(1048577)),false);
});
test('strict receipt, outage, blocked gateway, malformed body and redirects fail closed',async()=>{
 for(const bad of [
  ()=>Response.json({...valid,valid:false}),()=>Response.json({...valid,fullParse:false}),
  ()=>Response.json({...valid,contentSafety:false}),()=>Response.json({...valid,sha256:'0'.repeat(64)}),
  ()=>Response.json({...valid,mime:'application/pdf'}),()=>Response.json({...valid,size:1}),
  ()=>Response.json({...valid,policy:'old'}),()=>Response.json({...valid,extra:true}),
  ()=>Response.json({...valid,extra:'x'.repeat(3000)}),
  ()=>new Response('bad',{headers:{'Content-Type':'application/json'}}),
  ()=>new Response(JSON.stringify(valid)),()=>Response.json(valid,{status:503}),
  ()=>Response.json(valid,{status:403}),()=>Response.json(valid,{status:201}),
  ()=>Response.redirect('https://example.invalid/',302),()=>{throw Error('unavailable');}
 ])assert.equal(await createMediaValidator({fetch:bad},secret)(plan,bytes),false);
});
test('media composition requires Teste, both operational gates, valid private binding and secret',()=>{
 const env={NEO_CONNECT_AI_ENABLED:'1',NEO_CONNECT_AI_DRAFTS:'1',NEO_CONNECT_AI_MEDIA:'1',PRIVATE_VALIDATOR:{fetch:async()=>{throw Error('unexpected network');}},NEO_CONNECT_AI_VALIDATOR_SECRET:secret,NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY:'fixture'};
 const options={profile:testProfile,env,enableDrafts:true,call:async()=>{},sessionFor:async()=>null,authorizeCurrent:async()=>false};
 assert.equal(typeof createPrivateMediaTransfer(options)?.upload,'function');
 assert.equal(createPrivateMediaTransfer({...options,profile:{...testProfile,name:'production'}}),undefined);
 assert.equal(createPrivateMediaTransfer({...options,enableDrafts:false}),undefined);
 for(const [k,v] of [['NEO_CONNECT_AI_ENABLED','0'],['NEO_CONNECT_AI_DRAFTS','0'],['NEO_CONNECT_AI_MEDIA','0'],['PRIVATE_VALIDATOR',undefined],['NEO_CONNECT_AI_VALIDATOR_SECRET','bad']]){
  assert.equal(createPrivateMediaTransfer({...options,env:{...env,[k]:v}}),undefined);
 }
});

test('composed transfer blocks storage on VPC failure and checks stored bytes on success',async()=>{
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const principal={id:id(1),ownerId:id(2),environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
 const input={channel:'whatsapp',campaignId:id(3),publicationId:id(4),blockId:id(5),requestId:id(6),revision:0,mime:plan.mime,size:bytes.length,name:'fixture.jpg'};
 let row,stored,writes=0,healthy=false,authorized=true;
 const transfer=createPrivateMediaTransfer({
  profile:testProfile,enableDrafts:true,env:{
   NEO_CONNECT_AI_ENABLED:'1',NEO_CONNECT_AI_DRAFTS:'1',NEO_CONNECT_AI_MEDIA:'1',NEO_CONNECT_AI_VALIDATOR_SECRET:secret,NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY:'fixture',
   PRIVATE_VALIDATOR:{fetch:async()=>healthy?Response.json(valid):Response.json({valid:false},{status:503})}},
  authorizeCurrent:async()=>authorized,sessionFor:async()=>'fixture',
  call:async(path,{id:connectionId,ownerId,ticketId,action,data})=>{
   assert.equal(path,'media/ticket');assert.equal(connectionId,principal.id);assert.equal(ownerId,principal.ownerId);
   if(action==='issue')row={...data,ticketId,requestId:ticketId,connectionId,ownerId,bucket:'neo-campaign-images',path:ownerId+'/'+ticketId+'.jpg',blockType:'image',state:'issued',expiresAt:new Date(Date.now()+60000).toISOString()};
   if(action==='claim')row={...row,state:'uploading',leaseId:id(7)};
   if(action==='observe')return {...row,storageVersion:'fixture-version'};
   if(action==='finish')row={...row,state:data.state,sha256:data.sha256,storageVersion:data.storageVersion};
   return structuredClone(row);
  },
  request:async(url,opts)=>{
   assert.equal(opts.redirect,'manual');
   if(url.endsWith('/auth/v1/user'))return Response.json({id:principal.ownerId});
   if(opts.method==='POST'){writes++;stored=new Uint8Array(opts.body);return Response.json({});}
   return new Response(stored);
  }
 });
 await transfer.issue(principal,input);
 await assert.rejects(transfer.upload(principal,input.requestId,bytes,input.mime),/INVALID_MEDIA/);
 assert.equal(writes,0);assert.equal(row.state,'issued');
 healthy=true;authorized=false;
 await assert.rejects(transfer.upload(principal,input.requestId,bytes,input.mime),/FORBIDDEN/);
 assert.equal(writes,0);
 authorized=true;
 const result=await transfer.upload(principal,input.requestId,bytes,input.mime);
 assert.equal(result.state,'stored');assert.equal(result.sha256,sha256);assert.equal(writes,1);
 assert.equal((await transfer.resolve(principal,input.requestId,input)).sha256,sha256);
});
