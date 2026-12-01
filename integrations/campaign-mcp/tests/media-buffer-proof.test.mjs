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
