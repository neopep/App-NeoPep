import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {resumeStorageUpload} from '../../../release/connect-ai/central-20261201/resume-storage-upload.mjs';

function fixture() {
 const bytes=new Uint8Array(6*1024*1024+7).fill(23);
 const mime='video/mp4',storageVersion='version-1';
 const expected={size:bytes.length,mime,storageVersion,sha256:createHash('sha256').update(bytes).digest('hex')};
 let offset=0, loseResponse=true, patches=0;
 const options={expected,storageOrigin:'https://isolated.example',
  uploadUrl:'https://isolated.example/storage/v1/upload/resumable/id',
  approvedLimits:new Map([[mime,bytes.length]]),
  readRange:async({start,end})=>({start,end,total:bytes.length,mime,storageVersion,bytes:bytes.subarray(start,end)}),
  request:async(_url,init)=>{
   if(init.method==='PATCH'){
    assert.equal(Number(init.headers['Upload-Offset']),offset);
    assert.deepEqual(init.body,bytes.subarray(offset,offset+init.body.length));
    offset+=init.body.length;
    patches++;
    if(loseResponse){loseResponse=false;throw Error('connection interrupted');}
   }
   return new Response(null,{status:204,headers:{
    'Tus-Resumable':'1.0.0','Upload-Offset':String(offset),'Upload-Length':String(bytes.length)
   }});
  }};
 return {options,patches:()=>patches};
}

test('lost PATCH response resumes from server offset without sending the chunk again',async()=>{
 const f=fixture();
 await assert.rejects(resumeStorageUpload(f.options),/RECONCILIATION_REQUIRED/);
 assert.deepEqual(await resumeStorageUpload(f.options),{state:'transport_complete',offset:f.options.expected.size});
 await resumeStorageUpload(f.options);
 assert.equal(f.patches(),2);
});

test('origin and source verification fail before any write',async()=>{
 const f=fixture();
 await assert.rejects(resumeStorageUpload({...f.options,uploadUrl:'https://wrong.example/id'}),/TARGET_INVALID/);
 f.options.expected.sha256='0'.repeat(64);
 await assert.rejects(resumeStorageUpload(f.options),/INTEGRITY_UNVERIFIED/);
 assert.equal(f.patches(),0);
});
