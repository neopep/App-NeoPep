import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {certifyCampaignMedia} from '../../../release/connect-ai/central-20261201/certify-campaign-media.mjs';

function fixture() {
 const bytes=Uint8Array.of(1,2,3,4), mime='image/jpeg', storageVersion='v1';
 const expected={mime,storageVersion,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
 let finalized=0;
 const options={ticketId:'ticket',leaseId:'lease',transport:{state:'transport_complete',offset:4},expected,
  approvedLimits:new Map([[mime,4]]),
  readRange:async({start,end})=>({start,end,total:4,mime,storageVersion,bytes:bytes.slice(start,end)}),
  finalize:async input=>{finalized++;assert.equal(input.leaseId,'lease');return {...input,state:'stored'};}};
 return {options,finalized:()=>finalized};
}
test('only certified destination bytes reach the conditional finalizer',async()=>{
 const f=fixture();
 const result=await certifyCampaignMedia(f.options);
 assert.deepEqual(result,{ticketId:'ticket',state:'stored',...f.options.expected});
 assert.equal(f.finalized(),1);
});
test('transport completion cannot replace destination hash or version',async()=>{
 for(const changes of [{storageVersion:'v2'},{bytes:Uint8Array.of(4,3,2,1)}]){
  const f=fixture(),original=f.options.readRange;
  f.options.readRange=async range=>({...await original(range),...changes});
  await assert.rejects(certifyCampaignMedia(f.options),/MEDIA_INTEGRITY_UNVERIFIED/);
  assert.equal(f.finalized(),0);
 }
});
test('lost finalization response is not retried',async()=>{
 const f=fixture(),finalize=f.options.finalize;
 f.options.finalize=async input=>{await finalize(input);throw Error('response lost');};
 await assert.rejects(certifyCampaignMedia(f.options),/response lost/);
 assert.equal(f.finalized(),1);
});
