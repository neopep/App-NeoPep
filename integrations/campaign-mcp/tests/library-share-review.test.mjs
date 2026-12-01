import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewLibraryMaterial} from '../src/library-share-review.mjs';
import {createCampaignReader} from '../src/campaign-reader.mjs';
const id="aaaaaaaa-0000-4000-8000-000000000001";
const fixture={"path":"aaaaaaaa-0000-4000-8000-000000000002/aaaaaaaa-0000-4000-8000-000000000003.mp4","mime":"video/mp4","size":1024,"name":"private.mp4"};
const policy={"mode":"original","preview":true,"original":true,"member_download":false};
test('native campaign permission is independent of member download; projection never leaks paths',async()=>{
 for(const [f,p,expected] of [[fixture,policy,[true,true]],[fixture,{...policy,mode:'cover',preview:false,original:false,member_download:true},[false,false]],[{...fixture,size:52428801},policy,[true,false]],[{...fixture,mime:'application/pdf'},policy,[false,true]],[{...fixture,mime:'video/webm'},policy,[true,false]],[{...fixture,size:209715201},policy,[false,false]]]){
  const calls=[];
  const r=await reviewLibraryMaterial(id,async(name,body)=>{calls.push(body.p_action);return name==='neo_library'?{material:{id,body:'private',attachments:[f]}}:p;});
  assert.deepEqual([r.attachments[0].preview_authorized,r.attachments[0].original_authorized],expected);
  assert.deepEqual(calls,['get','get']);
  assert.ok(!JSON.stringify(r).includes('private'));
  assert.equal(r.status,'authorization_only');
 }
});
test('missing permissions or inconsistent material fail closed',async()=>{
 for(const material of [{id:'different',attachments:[]},{id,attachments:[fixture,fixture]},{id,attachments:[{...fixture,path:'https://example.invalid/a'}]}]){
  await assert.rejects(reviewLibraryMaterial(id,async()=>({material})),/NOT_FOUND_OR_FORBIDDEN|UPSTREAM_UNAVAILABLE/);
 }
 await assert.rejects(reviewLibraryMaterial(id,async name=>name==='neo_library'?{material:{id,attachments:[fixture]}}:null),/UPSTREAM_UNAVAILABLE/);
});
test('campaign reader uses authenticated native get only',async()=>{
 const calls=[];
 const p={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read']};
 const read=createCampaignReader({publishableKey:'fixture',sessionFor:async()=>'fixture',request:async(url,opt)=>{
  if(url.endsWith('/user'))return Response.json({id});
  const body=JSON.parse(opt.body);calls.push(body.p_action);
  return Response.json(url.endsWith('/neo_library')?{material:{id,attachments:[fixture]}}:policy);
 }});
 assert.equal((await read(p,'review_library_material',{channel:'whatsapp',material_id:id})).status,'authorization_only');
 assert.deepEqual(calls,['get','get']);
 await assert.rejects(read(p,'review_library_material',{channel:'whatsapp',material_id:id,path:fixture.path}),/INVALID_INPUT/);
 await assert.rejects(read({...p,scopes:[]},'review_library_material',{channel:'whatsapp',material_id:id}),/FORBIDDEN/);
 assert.equal(calls.length,2);
});
