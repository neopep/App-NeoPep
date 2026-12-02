import {test} from 'node:test';
import assert from 'node:assert/strict';
import {withMediaTransport} from '../src/media-http-router.mjs';
import {createMediaTransfer} from '../src/media-transfer.mjs';
import {createMediaValidator} from '../src/media-validator.mjs';
import {prepareStagedDraftAddition} from '../src/staged-draft-media.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const p={id:id(1),ownerId:id(2),environment:'test',campaignAdmin:true,expiresAt:Date.now()+600000,scopes:['campaigns:read','campaigns:drafts']};
const base='https://fixture.invalid/mcp/media/tickets',bytes=new Uint8Array([255,216,255,255,217]);
const input={channel:'whatsapp',campaignId:id(3),publicationId:id(4),blockId:id(5),requestId:id(6),revision:0,mime:'image/jpeg',size:bytes.length,name:'fixture.jpg'};
function fixture(){
 let row,stored,writes=0,scans=0,live=true;
 const broker={async ticket(principal,ticketId,action,data){
  if(action==='issue')row={...data,ticketId,requestId:ticketId,ownerId:principal.ownerId,connectionId:principal.id,bucket:'neo-campaign-images',path:principal.ownerId+'/'+ticketId+'.jpg',blockType:'image',state:'issued',expiresAt:new Date(Date.now()+60000).toISOString()};
  if(action==='claim')row={...row,state:'uploading',leaseId:id(9)};
  if(action==='observe')return {...row,storageVersion:'fixture-version'};
  if(action==='finish')row={...row,state:data.state,sha256:data.sha256,storageVersion:data.storageVersion};
  return structuredClone(row);
 }};
 const validateFull=createMediaValidator({async fetch(req){
  scans++;const data=new Uint8Array(await req.arrayBuffer());
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
  return Response.json({policy:'neopep-media-validation-v1',mime:req.headers.get('content-type'),size:data.length,sha256,valid:true,fullParse:true,contentSafety:true});
 }},'a'.repeat(64));
 const storage={async put(p,plan,data){writes++;stored=new Uint8Array(data);},async read(){return stored;}};
 const authorizeCurrent=async()=>live;
 const transfer=createMediaTransfer({broker,storage,authorizeCurrent,validateFull});
 const fallback=()=>new Response('native',{status:404});
 const options={environment:'test',enabled:true,authorize:async()=>p,authorizeCurrent,transfer,guideVersion:'fixture',guideReceipts:{verify:async(p,proof)=>proof==='proof'}};
 const handler=withMediaTransport(fallback,options);
 return {handler,transfer,fallback,options,writes:()=>writes,scans:()=>scans,revoke:()=>{live=false;}};
}
const issue=()=>{const body=JSON.stringify({...input,guideVersion:'fixture',guideReceipt:'proof'});return new Request(base,{method:'POST',headers:{Authorization:'Bearer fixture','Content-Type':'application/json','Content-Length':String(new TextEncoder().encode(body).length)},body});};
const put=()=>new Request(base+'/'+input.requestId,{method:'PUT',headers:{Authorization:'Bearer fixture','Content-Type':input.mime,'Content-Length':String(bytes.length)},body:bytes});
test('router disabled by default and in production; native MCP unaffected',async()=>{const f=fixture();for(const opts of [{enabled:false},{environment:'production'},{authorizeCurrent:undefined}])assert.equal(withMediaTransport(f.fallback,{...f.options,...opts}),f.fallback);assert.equal(await (await f.handler(new Request('https://fixture.invalid/mcp'))).text(),'native');});
test('HTTP issue and upload through real adapter, simulated VPC/broker/storage, native draft composition',async()=>{const f=fixture();assert.equal((await f.handler(issue())).status,201);const r=await f.handler(put());assert.equal(r.status,200);const receipt=await r.json();assert.equal(receipt.state,'stored');assert.equal(receipt.path,undefined);assert.equal(f.scans(),1);assert.equal(f.writes(),1);
 const native=await prepareStagedDraftAddition(p,{channel:input.channel,campaignId:input.campaignId,publicationId:input.publicationId,requestId:id(10),title:'Fixture',blocks:[{id:input.blockId,text:'Legenda',mediaTicketId:input.requestId}]},f.transfer.resolve);
 assert.equal(native.p_data.draft.blocks[0].media_path,p.ownerId+'/'+input.requestId+'.jpg');assert.equal((await f.handler(put())).status,409);assert.equal(f.writes(),1);});
test('revocation prevents upload before validation or storage',async()=>{const f=fixture();assert.equal((await f.handler(issue())).status,201);f.revoke();assert.equal((await f.handler(put())).status,403);assert.equal(f.scans(),0);assert.equal(f.writes(),0);});
