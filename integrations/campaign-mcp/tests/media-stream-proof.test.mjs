import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {verifyMediaStream} from '../../../release/connect-ai/central-20261201/media-stream-proof.mjs';

const mimes = ['image/jpeg','image/png','image/webp','application/pdf','video/mp4','video/quicktime'];
const data = Uint8Array.of(1,2,3,4);
const sha256 = createHash('sha256').update(data).digest('hex');
const stream = async function* (...chunks) { yield* chunks; };
const receipt = mime => ({mime, storageVersion:'version-1', size:data.length, sha256});

test('verifies byte identity across six MIME labels under explicit limits',async()=>{
 for(const mime of mimes){
  const expected=receipt(mime);
  assert.deepEqual(await verifyMediaStream(expected,expected,
   stream(data.subarray(0,2),data.subarray(2)),new Map([[mime,4]])),expected);
 }
});

test('rejects policy, MIME, version, length and digest drift',async()=>{
 const expected = receipt('video/quicktime');
 const limit = new Map([[expected.mime,4]]);
 const scenarios = [
  [expected,stream(data),new Map()],
  [{...expected,mime:'video/mp4'},stream(data),limit],
  [{...expected,storageVersion:'version-2'},stream(data),limit],
  [expected,stream(data.subarray(1)),limit],
  [expected,stream(data,data),limit],
  [expected,stream(Uint8Array.of(4,3,2,1)),limit]
 ];
 for(const [observed,chunks,policy] of scenarios)
  await assert.rejects(verifyMediaStream(expected,observed,chunks,policy),/MEDIA_INTEGRITY_UNVERIFIED/);
});

test('interrupted read yields no integrity receipt',async()=>{
 const expected=receipt('application/pdf');
 const interrupted=async function*(){yield data;throw Error('interrupted');};
 await assert.rejects(verifyMediaStream(expected,expected,interrupted(),
  new Map([[expected.mime,4]])),/interrupted/);
});
