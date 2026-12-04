import assert from 'node:assert/strict';
import {test} from 'node:test';
import {resumeRetainedCopy} from '../src/retained-copy-resume.mjs';

const binding={ticketId:'fixture-ticket',reservationId:'fixture-reservation'};
function fixture(){
 const bytes=Uint8Array.of(1,2,3);
 const events=[];
 const ticket={...binding,state:'issued',destinationExists:false};
 let writes=0;
 const options={binding,inspect:async()=>({...ticket}),readSource:async()=>({bytes,version:'v1'}),
  validateSource:async(_binding,copy,version)=>version==='v1'&&copy.every((value,i)=>value===bytes[i]),
  uploadIssued:async(_binding,copy)=>{
   assert.deepEqual(copy,bytes);
   writes++;
   ticket.state='stored';
   return {...ticket};
  },resolveStored:async()=>({state:'stored'}),observe:event=>events.push(event)};
 return {options,ticket,events,writes:()=>writes};
}
test('same issued ticket resumes, stored replay skips reading and writing',async()=>{
 const f=fixture();
 assert.deepEqual(await resumeRetainedCopy(f.options),{state:'stored'});
 f.options.readSource=()=>assert.fail('read on replay');
 await resumeRetainedCopy(f.options);
 assert.equal(f.writes(),1);
});
test('uncertain state or existing destination blocks writing',async()=>{
 for(const change of [{state:'uploading'},{destinationExists:true},{leaseId:'lease'}]){
  const f=fixture();
  Object.assign(f.ticket,change);
  await assert.rejects(resumeRetainedCopy(f.options),/COPY_RESULT_UNCERTAIN/);
  assert.equal(f.writes(),0);
 }
});
test('read failure emits only a fixed stage and preserves the existing ticket',async()=>{
 const f=fixture();
 f.options.readSource=async()=>{throw Error('private locator');};
 await assert.rejects(resumeRetainedCopy(f.options),/private locator/);
 assert.deepEqual(f.events,[{event:'RETAINED_COPY_STAGE_FAILED',stage:'storage_read'}]);
 assert.equal(f.writes(),0);
});
test('lost upload response is reconciled by stored replay',async()=>{
 const f=fixture(), upload=f.options.uploadIssued;
 f.options.uploadIssued=async(...args)=>{await upload(...args);throw Error('lost response');};
 await assert.rejects(resumeRetainedCopy(f.options),/lost response/);
 assert.deepEqual(await resumeRetainedCopy(f.options),{state:'stored'});
 assert.equal(f.writes(),1);
});
test('mismatched reservation and failed validation stop before upload',async()=>{
 const f=fixture();
 f.ticket.reservationId='other';
 await assert.rejects(resumeRetainedCopy(f.options),/COPY_BINDING_CHANGED/);
 f.ticket.reservationId=binding.reservationId;
 f.options.validateSource=async()=>false;
 await assert.rejects(resumeRetainedCopy(f.options),/COPY_SOURCE_UNVERIFIED/);
 assert.equal(f.writes(),0);
});
