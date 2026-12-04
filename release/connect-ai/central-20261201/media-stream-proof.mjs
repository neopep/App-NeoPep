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
