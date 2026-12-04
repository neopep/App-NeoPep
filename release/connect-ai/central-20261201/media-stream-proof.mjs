// Offline acceptance utility. Verify bytes read from an immutable Storage
// version without buffering a second full copy or writing to any destination.
import {createHash} from 'node:crypto';

const formats = new Set(['image/jpeg','image/png','image/webp','application/pdf','video/mp4','video/quicktime']);

export async function verifyMediaStream(expected, observed, chunks, approvedLimits) {
 const limit = approvedLimits instanceof Map && approvedLimits.get(expected?.mime);
 if (!formats.has(expected?.mime) || !Number.isSafeInteger(limit) || limit < 1 ||
     !Number.isSafeInteger(expected?.size) || expected.size < 1 || expected.size > limit ||
     !/^[0-9a-f]{64}$/.test(expected?.sha256 || '') ||
     typeof expected?.storageVersion !== 'string' || !expected.storageVersion ||
     observed?.storageVersion !== expected.storageVersion || observed?.mime !== expected.mime ||
     typeof chunks?.[Symbol.asyncIterator] !== 'function') throw Error('MEDIA_INTEGRITY_UNVERIFIED');

 const digest = createHash('sha256');
 let size = 0;
 for await (const chunk of chunks) {
  if (!(chunk instanceof Uint8Array) || chunk.byteLength > expected.size - size)
   throw Error('MEDIA_INTEGRITY_UNVERIFIED');
  size += chunk.byteLength;
  digest.update(chunk);
 }
 const sha256 = digest.digest('hex');
 if (size !== expected.size || sha256 !== expected.sha256) throw Error('MEDIA_INTEGRITY_UNVERIFIED');
 return {mime:expected.mime, storageVersion:expected.storageVersion, size, sha256};
}

// Adapter contract for an authorized reader. Each range must come from the
// same immutable source version. The caller owns retry and ticket state.
export async function verifyMediaRanges(expected, readRange, approvedLimits, chunkSize = 256 * 1024) {
 if (typeof readRange !== 'function' || !Number.isSafeInteger(chunkSize) ||
     chunkSize < 1 || chunkSize > 1024 * 1024) throw Error('MEDIA_INTEGRITY_UNVERIFIED');
 async function* ranges() {
  for (let start = 0; start < expected.size;) {
   const end = Math.min(start + chunkSize, expected.size);
   const range = await readRange({start,end,storageVersion:expected.storageVersion});
   if (range?.start !== start || range.end !== end || range.total !== expected.size ||
       range.storageVersion !== expected.storageVersion || range.mime !== expected.mime ||
       !(range.bytes instanceof Uint8Array) || range.bytes.byteLength !== end - start)
    throw Error('MEDIA_INTEGRITY_UNVERIFIED');
   yield range.bytes;
   start = end;
  }
 }
 return verifyMediaStream(expected,expected,ranges(),approvedLimits);
}
