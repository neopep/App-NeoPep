import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createProductionMediaHttp} from '../src/production-media-http.mjs';
const base='https://connect.neopep.com.br/media/v1/tickets/00000000-0000-0000-0000-000000000001';
const principal={environment:'production',campaignAdmin:true,expiresAt:Date.now()+60000,scopes:['campaigns:read','campaigns:drafts','campaigns:media'],id:'a',ownerId:'b'};
const request=(method='GET',suffix='',headers={},body)=>new Request(base+suffix,{method,headers:{Authorization:'Bearer fixture',...headers},body});
function fixture({authorize=async()=>principal,ticket={state:'issued',mime:'image/jpeg',size:3},productionOriginals=false}={}){
 let writes=0,reads=0;
 const handler=createProductionMediaHttp({enabled:true,productionOriginals,authorize,transfer:{status:async()=>{reads++;return ticket},upload:async(_p,_id,bytes)=>{writes++;assert.equal(bytes.length,3);return {state:'stored'}}}});
 return {handler,counts:()=>[reads,writes]};
}
const put=(headers={},body=new Uint8Array(3))=>request('PUT','/content',{'content-type':'image/jpeg','content-length':'3',...headers},body);
test('closed gate and existing routes preserved',async()=>{assert.equal(createProductionMediaHttp(),undefined);assert.equal(await fixture().handler(new Request('https://connect.neopep.com.br/mcp')),null)});
test('old scopes denied before ticket read',async()=>{const f=fixture({authorize:async()=>({...principal,scopes:principal.scopes.slice(0,2)})});assert.equal((await f.handler(request())).status,403);assert.deepEqual(f.counts(),[0,0])});
test('no browser-origin or cookies',async()=>{const f=fixture();assert.equal((await f.handler(request('GET','',{origin:'https://other.invalid'}))).status,403);assert.equal((await f.handler(request('GET','',{cookie:'x=y'}))).status,403);assert.deepEqual(f.counts(),[0,0])});
test('ticket status and bounded upload',async()=>{const f=fixture();assert.equal((await f.handler(request())).status,200);assert.equal((await f.handler(put())).status,200);assert.deepEqual(f.counts(),[2,1])});
test('length and MIME rejected before storage',async()=>{const f=fixture();for(const req of [put({'content-length':'4'}),put({},new Uint8Array(2)),put({},new Uint8Array(4)),put({'content-type':'video/mp4'}),put({'content-encoding':'gzip'})])assert.equal((await f.handler(req)).status,400);assert.equal(f.counts()[1],0)});
test('revocation during read prevents upload',async()=>{let n=0;const f=fixture({authorize:async()=>++n===1?principal:null});assert.equal((await f.handler(put())).status,403);assert.equal(f.counts()[1],0)});
test('originals remain disabled by default',async()=>{const f=fixture({ticket:{state:'issued',mime:'application/pdf',size:3}});assert.equal((await f.handler(put({'content-type':'application/pdf'}))).status,400);assert.equal(f.counts()[1],0)});
