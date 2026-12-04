// The authorized broker supplies a persisted TUS upload URL and an immutable
// source reader. This function never creates an upload or changes object ACLs.
import {verifyMediaRanges} from './media-stream-proof.mjs';

const tus = '1.0.0';
const chunkSize = 6 * 1024 * 1024;

export async function resumeStorageUpload({
 uploadUrl, storageOrigin, expected, readRange, approvedLimits, request
}) {
 const url = new URL(uploadUrl);
 if (url.protocol !== 'https:' || url.origin !== storageOrigin || url.username ||
     url.password || url.hash || typeof request !== 'function')
  throw Error('UPLOAD_TARGET_INVALID');

 // Certify the complete source before writing. The reader must pin the
 // immutable version throughout both verification and transmission.
 const proof = await verifyMediaRanges(expected, readRange, approvedLimits);
 const head = await request(url.href,{method:'HEAD',redirect:'error',headers:{'Tus-Resumable':tus}});
 const number = (response, name) => {
  const value=response.headers.get(name);
  return /^\d+$/.test(value??'') ? Number(value) : NaN;
 };
 let offset=number(head,'Upload-Offset');
 if (!head.ok || head.headers.get('Tus-Resumable')!==tus ||
     number(head,'Upload-Length')!==proof.size || !Number.isSafeInteger(offset) ||
     offset<0 || offset>proof.size) throw Error('UPLOAD_STATE_UNVERIFIED');

 while (offset<proof.size) {
  const end=Math.min(offset+chunkSize,proof.size);
  const range=await readRange({start:offset,end,storageVersion:proof.storageVersion});
  if (range?.start!==offset || range.end!==end || range.total!==proof.size ||
      range.storageVersion!==proof.storageVersion || range.mime!==proof.mime ||
      !(range.bytes instanceof Uint8Array) || range.bytes.byteLength!==end-offset)
   throw Error('MEDIA_INTEGRITY_UNVERIFIED');
  let response;
  try {
   response=await request(url.href,{method:'PATCH',redirect:'error',headers:{
    'Tus-Resumable':tus,'Upload-Offset':String(offset),'Content-Type':'application/offset+octet-stream'
   },body:range.bytes});
  } catch {
   throw Error('UPLOAD_RECONCILIATION_REQUIRED');
  }
  if (response.status!==204 || response.headers.get('Tus-Resumable')!==tus ||
      number(response,'Upload-Offset')!==end) throw Error('UPLOAD_RECONCILIATION_REQUIRED');
  offset=end;
 }
 // A transport offset is not a Storage certificate. The caller must verify
 // the committed destination object and finalize the existing ticket.
 return {state:'transport_complete',offset};
}
