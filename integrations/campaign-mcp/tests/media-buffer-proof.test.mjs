import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {approvedMediaBuffer} from '../../../release/connect-ai/central-20261201/media-buffer-proof.mjs';

test('offline contract rejects missing or same-length replaced data and verifies the exact owned copy',()=>{
 const original=Buffer.from('synthetic-media');
 const receipt={mime:'image/jpeg',size:original.length,
  sha256:createHash('sha256').update(original).digest('hex')};
 const composed=approvedMediaBuffer(receipt,original);
 const replaced=Buffer.from(original);
 replaced[0]^=1;
 for(const download of [null,replaced,original.subarray(1)])
  assert.throws(()=>approvedMediaBuffer(receipt,download),/MEDIA_INTEGRITY_UNVERIFIED/);
 assert.throws(()=>approvedMediaBuffer({...receipt,sha256:''},original),/MEDIA_INTEGRITY_UNVERIFIED/);
 assert.throws(()=>approvedMediaBuffer({...receipt,size:1048577},original),/MEDIA_INTEGRITY_UNVERIFIED/);
 original[0]^=1;
 assert.equal(createHash('sha256').update(composed).digest('hex'),receipt.sha256);
});

test('offline contract enforces each approved MIME limit and rejects unsupported formats',()=>{
 for(const [mime,limit] of [['image/jpeg',1048576],['application/pdf',5242880],['video/mp4',5242880]]){
  const data=Buffer.alloc(limit,0x5a);
  const receipt={mime,size:data.length,sha256:createHash('sha256').update(data).digest('hex')};
  assert.deepEqual(approvedMediaBuffer(receipt,data),data);
  const excess=Buffer.alloc(limit+1,0x5a);
  assert.throws(()=>approvedMediaBuffer({mime,size:excess.length,sha256:createHash('sha256').update(excess).digest('hex')},excess),/MEDIA_INTEGRITY_UNVERIFIED/);
 }
 const data=Buffer.from('fixture');
 const receipt={size:data.length,sha256:createHash('sha256').update(data).digest('hex')};
 for(const mime of ['video/quicktime','image/png','application/octet-stream',undefined])
  assert.throws(()=>approvedMediaBuffer({...receipt,mime},data),/MEDIA_INTEGRITY_UNVERIFIED/);
});

test('offline contract verifies the exact byte range of a typed-array view and rejects malformed receipts',()=>{
 const source=Uint8Array.from([9,1,2,3,9]);
 const view=source.subarray(1,4);
 const receipt={mime:'application/pdf',size:3,sha256:createHash('sha256').update(view).digest('hex')};
 const approved=approvedMediaBuffer(receipt,view);
 assert.deepEqual(approved,Buffer.from([1,2,3]));
 source.fill(0);
 assert.deepEqual(approved,Buffer.from([1,2,3]));
 for(const invalid of [null,{...receipt,size:0},{...receipt,size:3.5},{...receipt,sha256:receipt.sha256.toUpperCase()}])
  assert.throws(()=>approvedMediaBuffer(invalid,approved),/MEDIA_INTEGRITY_UNVERIFIED/);
 assert.throws(()=>approvedMediaBuffer(receipt,approved.buffer),/MEDIA_INTEGRITY_UNVERIFIED/);
});

test('dry run checks native queue order, version and every downloaded buffer',async()=>{
 const {verifyNativeMediaSequence}=await import('../../../release/connect-ai/central-20261201/media-buffer-proof.mjs');
 const bytes=Buffer.from('synthetic-native-bytes');
 const sha256=createHash('sha256').update(bytes).digest('hex');
 const binding={publicationId:'fixture',revision:3,mime:'video/mp4',size:bytes.length,sha256};
 const approved=[
  {...binding,ordinal:2,blockId:'one',storageVersion:'v1'},
  {...binding,ordinal:4,blockId:'two',storageVersion:'v2'}
 ];
 const download=async row=>({storageVersion:row.storageVersion,bytes});
 assert.deepEqual(await verifyNativeMediaSequence(approved,structuredClone(approved),download),[bytes,bytes]);
 await assert.rejects(verifyNativeMediaSequence(approved,approved.slice().reverse(),download),/MEDIA_INTEGRITY_UNVERIFIED/);
 await assert.rejects(verifyNativeMediaSequence(approved,approved,async row=>({...await download(row),storageVersion:'replaced'})),/MEDIA_INTEGRITY_UNVERIFIED/);
 await assert.rejects(verifyNativeMediaSequence(approved,approved,async row=>row.ordinal===4?null:download(row)),/MEDIA_INTEGRITY_UNVERIFIED/);
 const changed=Buffer.from(bytes);changed[0]^=1;
 await assert.rejects(verifyNativeMediaSequence(approved,approved,async row=>({...await download(row),bytes:changed})),/MEDIA_INTEGRITY_UNVERIFIED/);
});
