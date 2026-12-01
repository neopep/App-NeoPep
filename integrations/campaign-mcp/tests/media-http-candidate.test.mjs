import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createMediaHttpCandidate} from '../src/media-http-candidate.mjs';
const id='00000000-0000-4000-8000-000000000001',base='https://fixture.invalid/mcp/media/tickets';
const p={environment:'test',campaignAdmin:true,expiresAt:Date.now()+60000,scopes:['campaigns:read','campaigns:drafts']};
function setup(overrides={}){
 let calls=[];const ticket={ticketId:id,state:'issued',mime:'image/jpeg',size:3};
 const transfer={issue:async(a,v)=>{calls.push(['issue',a,v]);return ticket;},status:async(a,v)=>{calls.push(['status',a,v]);return ticket;},upload:async(a,b,c,d)=>{calls.push(['upload',a,b,[...c],d]);return {...ticket,state:'stored'};}};
 return {calls,handler:createMediaHttpCandidate({environment:'test',enabled:true,authorize:async()=>p,transfer,guideReceipts:{verify:async(a,v)=>v==='proof'},guideVersion:'v1',...overrides})};
}
function req(path='',method='GET',body,headers={}){return new Request(base+path,{method,headers:{Authorization:'Bearer fixture',...(body?{'Content-Length':String(typeof body==='string'?Buffer.byteLength(body):body.length)}:{}),...headers},...(body?{body}:{})});}
const jpg=new Uint8Array([1,2,3]);
const put=(body=jpg,headers={})=>req('/'+id,'PUT',body,{'Content-Type':'image/jpeg',...headers});
const issue=(fields={})=>req('','POST',JSON.stringify({channel:'whatsapp',revision:0,guideVersion:'v1',guideReceipt:'proof',...fields}),{'Content-Type':'application/json'});
test('disabled and production never authorize or transfer',async()=>{for(const opts of [{enabled:false},{environment:'production'}]){const {handler,calls}=setup({...opts,authorize:()=>{throw Error('called');}});assert.equal((await handler(issue())).status,404);assert.equal(calls.length,0);}});
test('issue requires guide and permitted channel; only metadata goes to transfer',async()=>{const {handler,calls}=setup();assert.equal((await handler(issue({guideReceipt:'bad'}))).status,403);assert.equal((await handler(issue({channel:'app'}))).status,403);assert.equal((await handler(issue({requestId:id}))).status,201);assert.deepEqual(calls,[['issue',p,{channel:'whatsapp',revision:0,requestId:id}]]);});
test('status and upload bind ticket, MIME, length and principal',async()=>{const {handler,calls}=setup();assert.equal((await handler(req('/'+id))).status,200);const r=await handler(put());assert.equal(r.status,200);assert.equal((await r.json()).state,'stored');assert.deepEqual(calls.at(-1),['upload',p,id,[1,2,3],'image/jpeg']);});
test('reject unsafe requests before any upload',async()=>{const {handler,calls}=setup();for(const [r,code] of [[put(jpg,{Origin:'https://evil.invalid'}),403],[put(jpg,{'Content-Encoding':'gzip'}),403],[put(jpg,{'Content-Type':'video/quicktime'}),415],[put(jpg,{'Content-Length':'1048577'}),413],[put(jpg,{'Content-Length':'2'}),409],[put(new Uint8Array([1,2]),{'Content-Length':'3'}),400],[put(new Uint8Array([1,2,3,4]),{'Content-Length':'3'}),413],[req('/'+id+'?url=evil'),403]])assert.equal((await handler(r)).status,code);assert.equal(calls.filter(c=>c[0]==='upload').length,0);});
test('auth, expiry and scope fail closed',async()=>{for(const principal of [null,{...p,revoked:true},{...p,expiresAt:1},{...p,scopes:['campaigns:read']}]){const {handler,calls}=setup({authorize:async()=>principal});assert.equal((await handler(put())).status,403);assert.equal(calls.length,0);}});
test('slow body and uncertain upload fail closed without retries',async()=>{const {handler,calls}=setup({bodyTimeout:20});const body=new ReadableStream({start(c){c.enqueue(new Uint8Array([1]));}});const r=new Request(base+'/'+id,{method:'PUT',headers:{Authorization:'Bearer fixture','Content-Type':'image/jpeg','Content-Length':'3'},body,duplex:'half'});assert.equal((await handler(r)).status,408);assert.equal(calls.filter(c=>c[0]==='upload').length,0);let attempts=0;const broken=setup({transfer:{issue:async()=>{},status:async()=>({state:'issued',mime:'image/jpeg',size:3}),upload:async()=>{attempts++;throw Error('UPLOAD_UNCERTAIN');}}});assert.equal((await broken.handler(put())).status,409);assert.equal(attempts,1);});

test('existing-publication attachment is not advertised or accepted',async()=>{const {handler,calls}=setup();assert.equal((await handler(issue({revision:1}))).status,400);assert.equal(calls.length,0);});
