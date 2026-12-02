import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMediaTransfer,createNativeMediaStorage} from '../src/media-transfer.mjs';
import {prepareStagedDraftAddition} from '../src/staged-draft-media.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const p={id:id(1),ownerId:id(2),environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
const input={channel:'whatsapp',campaignId:id(3),publicationId:id(4),blockId:id(5),requestId:id(6),revision:0,mime:'image/jpeg',size:5,name:'fixture.jpg'};
const bytes=new Uint8Array([255,216,255,255,217]); // signature fixture only, not a decoded JPEG
function fixture({valid=true,corrupt=false,authorizeCurrent=async()=>true,onValidate=()=>{},onPut=()=>{},onRead=()=>{},changeDuringRead=false}={}){
 let row,stored,writes=0,objectVersion='version-1';
 const broker={async ticket(p,i,a,d){
  if(a==='issue')row={...d,ticketId:i,requestId:i,connectionId:p.id,ownerId:p.ownerId,bucket:'neo-campaign-images',path:p.ownerId+'/'+i+'.jpg',blockType:'image',state:'issued',expiresAt:new Date(Date.now()+60000).toISOString()};
  if(a==='claim')row={...row,state:'uploading',leaseId:id(9)};
  if(a==='observe')return {...structuredClone(row),storageVersion:objectVersion};
  if(a==='finish'&&d.state==='stored'&&d.storageVersion!==objectVersion)throw Error('object_version_changed');
  if(a==='finish')row={...row,state:d.state,sha256:d.sha256,storageVersion:d.storageVersion};
  if(a==='inspect'&&row.state==='stored'&&row.storageVersion!==objectVersion)throw Error('MEDIA_NOT_VERIFIED');
  return structuredClone(row);
 }};
 const storage={async put(p,plan,b){writes++;stored=new Uint8Array(b);onPut();},async read(){onRead();if(changeDuringRead)objectVersion='version-2';return corrupt?new Uint8Array(5):stored;}};
 const transfer=createMediaTransfer({broker,storage,authorizeCurrent,validateFull:async()=>{onValidate();return valid;}});
 return {transfer,writes:()=>writes,replace:()=>{objectVersion='version-3';}};
}
test('ticket transfer verifies bytes, readback hash, immutable target and no private paths in public receipt',async()=>{
 const f=fixture();const issued=await f.transfer.issue(p,input);
 assert.equal(issued.state,'issued');assert.equal(issued.path,undefined);
 const done=await f.transfer.upload(p,input.requestId,bytes,input.mime);
 assert.equal(done.state,'stored');assert.equal(done.sha256.length,64);assert.equal(done.bucket,undefined);
 const native=await prepareStagedDraftAddition(p,{channel:input.channel,campaignId:input.campaignId,publicationId:input.publicationId,requestId:id(10),title:'Fixture',blocks:[{id:input.blockId,text:'*Legenda*',mediaTicketId:input.requestId}]},f.transfer.resolve);
 assert.equal(native.p_data.draft.blocks[0].media_path,p.ownerId+'/'+input.requestId+'.jpg');
 assert.equal(native.p_data.draft.blocks[0].text,'*Legenda*');
 await assert.rejects(f.transfer.resolve(p,input.requestId,{...input,blockId:id(99)}),/MEDIA_NOT_VERIFIED/);
 await assert.rejects(f.transfer.upload(p,input.requestId,bytes,input.mime),/TICKET_NOT_AVAILABLE/);
 assert.equal(f.writes(),1);
});
test('full format validation required; uncertain upload never automatically repeats',async()=>{
 const f=fixture({valid:false});await f.transfer.issue(p,input);
 await assert.rejects(f.transfer.upload(p,input.requestId,bytes,input.mime),/INVALID_MEDIA/);
 assert.equal(f.writes(),0);
 const g=fixture({corrupt:true});await g.transfer.issue(p,input);
 await assert.rejects(g.transfer.upload(p,input.requestId,bytes,input.mime),/UPLOAD_UNCERTAIN/);
 await assert.rejects(g.transfer.upload(p,input.requestId,bytes,input.mime),/TICKET_NOT_AVAILABLE/);
 assert.equal(g.writes(),1);
 await assert.rejects(f.transfer.issue({...p,environment:'production'},input),/FORBIDDEN/);
 await assert.rejects(f.transfer.issue(p,{...input,size:1048577}),/INVALID_MEDIA/);
});
test('native adapter uses fixed private storage, no upsert, no redirects, and verifies identity',async()=>{
 const calls=[];
 const storage=createNativeMediaStorage({publishableKey:'fixture',sessionFor:async()=>'fixture-token',request:async(url,opts)=>{
  calls.push({url,opts});if(url.endsWith('/auth/v1/user'))return Response.json({id:p.ownerId});
  return opts.method==='POST'?Response.json({}):new Response(bytes);
 }});
 const f=fixture();await f.transfer.issue(p,input);await f.transfer.upload(p,input.requestId,bytes,input.mime);
 const plan=await f.transfer.resolve(p,input.requestId,input);
 await storage.put(p,plan,bytes);assert.deepEqual(await storage.read(p,plan),bytes);
 assert.equal(calls[1].opts.headers['x-upsert'],'false');assert.equal(calls[1].opts.redirect,'manual');
 assert.match(calls[3].url,/\/storage\/v1\/object\/authenticated\/neo-campaign-images\//);
 await assert.rejects(storage.put(p,{...plan,path:'other/private.jpg'},bytes),/INVALID_MEDIA/);
});

test('revocation during scan prevents storage',async()=>{let allowed=true;const f=fixture({authorizeCurrent:async()=>allowed,onValidate:()=>{allowed=false;}});await f.transfer.issue(p,input);await assert.rejects(f.transfer.upload(p,input.requestId,bytes,input.mime),/FORBIDDEN/);assert.equal(f.writes(),0);});
test('revocation after storage write marks outcome uncertain and does not retry',async()=>{let allowed=true;const f=fixture({authorizeCurrent:async()=>allowed,onPut:()=>{allowed=false;}});await f.transfer.issue(p,input);await assert.rejects(f.transfer.upload(p,input.requestId,bytes,input.mime),/UPLOAD_UNCERTAIN/);allowed=true;await assert.rejects(f.transfer.upload(p,input.requestId,bytes,input.mime),/TICKET_NOT_AVAILABLE/);assert.equal(f.writes(),1);});
test('revocation during readback prevents resolving ticket to draft',async()=>{let allowed=true,revokeOnRead=false;const f=fixture({authorizeCurrent:async()=>allowed,onRead:()=>{if(revokeOnRead)allowed=false;}});await f.transfer.issue(p,input);await f.transfer.upload(p,input.requestId,bytes,input.mime);revokeOnRead=true;await assert.rejects(f.transfer.resolve(p,input.requestId,input),/FORBIDDEN/);});


test('upload snapshots caller bytes before authorization and isolates validator buffer',async()=>{
 const inputBytes=new Uint8Array(bytes);
 let changed=false;
 const f=fixture({authorizeCurrent:async()=>{if(changed)inputBytes.fill(0);return true;},onValidate:()=>{}});
 await f.transfer.issue(p,input);changed=true;
 const result=await f.transfer.upload(p,input.requestId,inputBytes,input.mime);
 assert.equal(result.state,'stored');assert.equal(f.writes(),1);assert.deepEqual(inputBytes,new Uint8Array(5));
});
test('issue rejects a reused ticket bound to another publication or size',async()=>{
 for(const changed of [{publicationId:id(99)},{size:6},{name:'other.jpg'}]){
  const transfer=createMediaTransfer({authorizeCurrent:async()=>true,validateFull:async()=>true,storage:{},broker:{ticket:async(_p,i,a,d)=>({...d,...changed,ticketId:i,requestId:i,ownerId:p.ownerId,connectionId:p.id,bucket:'neo-campaign-images',path:p.ownerId+'/'+i+'.jpg',blockType:'image',state:'issued',expiresAt:new Date(Date.now()+60000).toISOString()})}});
  await assert.rejects(transfer.issue(p,input),/MEDIA_NOT_VERIFIED/);
 }
});

test('rejects an altered finish receipt and marks storage outcome uncertain',async()=>{
 let row,stored,writes=0,uncertain=0;
 const broker={async ticket(p,i,a,d){
  if(a==='issue')row={...d,ticketId:i,requestId:i,connectionId:p.id,ownerId:p.ownerId,bucket:'neo-campaign-images',path:p.ownerId+'/'+i+'.jpg',blockType:'image',state:'issued',expiresAt:new Date(Date.now()+60000).toISOString()};
  if(a==='claim')row={...row,state:'uploading',leaseId:id(9)};
  if(a==='observe')return {...row,storageVersion:'version-1'};
  if(a==='finish'&&d.state==='stored')return {...row,state:'stored',sha256:d.sha256,storageVersion:d.storageVersion,publicationId:id(99)};
  if(a==='finish'&&d.state==='uncertain'){uncertain++;row={...row,state:'uncertain'};}
  return structuredClone(row);
 }};
 const transfer=createMediaTransfer({broker,storage:{put:async(_p,_plan,b)=>{writes++;stored=new Uint8Array(b);},read:async()=>stored},authorizeCurrent:async()=>true,validateFull:async()=>true});
 await transfer.issue(p,input);
 await assert.rejects(transfer.upload(p,input.requestId,bytes,input.mime),/UPLOAD_UNCERTAIN/);
 assert.equal(writes,1);assert.equal(uncertain,1);
 await assert.rejects(transfer.upload(p,input.requestId,bytes,input.mime),/TICKET_NOT_AVAILABLE/);
});


test('a version change during readback cannot confirm a ticket even if bytes match',async()=>{
 const f=fixture({changeDuringRead:true});await f.transfer.issue(p,input);
 await assert.rejects(f.transfer.upload(p,input.requestId,bytes,input.mime),/UPLOAD_UNCERTAIN/);
 assert.equal(f.writes(),1);
 await assert.rejects(f.transfer.upload(p,input.requestId,bytes,input.mime),/TICKET_NOT_AVAILABLE/);
});
test('a replaced object with identical bytes cannot resolve a stored ticket',async()=>{
 const f=fixture();await f.transfer.issue(p,input);
 const stored=await f.transfer.upload(p,input.requestId,bytes,input.mime);
 assert.equal(stored.storageVersion,undefined);
 const resolved=await f.transfer.resolve(p,input.requestId,input);
 assert.equal(resolved.storageVersion,'version-1');
 f.replace();await assert.rejects(f.transfer.resolve(p,input.requestId,input),/MEDIA_NOT_VERIFIED/);
});

test('cross-channel copy reserves a new private object and reuses a verified destination on replay',async()=>{
 const rows=new Map(), objects=new Map();
 const broker={async ticket(actor,key,action,data){
  let row=rows.get(key);
  if(action==='issue'&&!row)row={...data,ticketId:key,requestId:key,connectionId:actor.id,ownerId:actor.ownerId,
   bucket:'neo-campaign-images',path:actor.ownerId+'/'+key+'.jpg',blockType:'image',state:'issued',
   expiresAt:new Date(Date.now()+60000).toISOString()};
  if(action==='claim'){
   if(row.state!=='issued')throw Error('TICKET_NOT_AVAILABLE');
   row={...row,state:'uploading',leaseId:id(99)};
  }
  if(action==='observe')return {...row,storageVersion:key};
  if(action==='finish')row={...row,state:data.state,sha256:data.sha256,storageVersion:data.storageVersion};
  rows.set(key,row);
  return structuredClone(row);
 }};
 const storage={async put(_actor,plan,value){
  assert.ok(!objects.has(plan.path));
  objects.set(plan.path,new Uint8Array(value));
 },async read(_actor,plan){return objects.get(plan.path);}};
 const transfer=createMediaTransfer({broker,storage,authorizeCurrent:async()=>true,validateFull:async()=>true});
 const destination={channel:'app',campaignId:id(7),publicationId:id(8),blockId:id(11),requestId:id(12),revision:0};
 await transfer.issue(p,input);
 const uploaded=await transfer.upload(p,input.requestId,bytes,input.mime);
 const copied=await transfer.copyBoundMedia(p,input.requestId,input,destination);
 assert.equal(copied.sha256,uploaded.sha256);
 assert.equal(copied.path,p.ownerId+'/'+destination.requestId+'.jpg');
 assert.deepEqual(await transfer.copyBoundMedia(p,input.requestId,input,destination),copied);
 assert.equal(objects.size,2);
 const concurrent={...destination,blockId:id(31),requestId:id(32)};
 const results=await Promise.allSettled([
  transfer.copyBoundMedia(p,input.requestId,input,concurrent),
  transfer.copyBoundMedia(p,input.requestId,input,concurrent)
 ]);
 assert.ok(results.some(result=>result.status==='fulfilled'));
 assert.ok(results.every(result=>result.status==='fulfilled'||result.reason.message==='TICKET_NOT_AVAILABLE'));
 assert.equal(objects.size,3);
 const recovered=await transfer.copyBoundMedia(p,input.requestId,input,concurrent);
 assert.equal(recovered.sha256,copied.sha256);
 assert.equal(objects.size,3);
 await assert.rejects(transfer.copyBoundMedia(p,input.requestId,input,{...destination,publicationId:id(21)}),/MEDIA_NOT_VERIFIED/);
 // Real drafts advance past the revision that originally issued the ticket.
 const saved={...input,revision:3};
 const newDestination={...destination,blockId:id(35),requestId:id(36)};
 const copyFromSaved=createMediaTransfer({broker,storage,authorizeCurrent:async()=>true,validateFull:async()=>true,
  readCopySource:async(_actor,key,binding)=>{
   assert.equal(key,input.requestId);
   assert.equal(binding.revision,3);
   return {ticketId:key,uploadRevision:0,revision:3,mime:input.mime,size:input.size,
    name:input.name,sha256:uploaded.sha256,storageVersion:key};
  }
 });
 const fromSaved=await copyFromSaved.copyBoundMedia(p,input.requestId,saved,newDestination);
 objects.delete(p.ownerId+'/'+input.requestId+'.jpg');
 assert.equal(objects.size,3);
 assert.deepEqual(await copyFromSaved.resolve(p,newDestination.requestId,newDestination),fromSaved);
 assert.deepEqual(await transfer.resolve(p,destination.requestId,destination),copied);
});
