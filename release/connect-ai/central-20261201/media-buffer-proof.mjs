// Offline reference for a future executor capability. This module is not
// installed or loaded by the application, the worker, or Windows.
import {createHash} from 'node:crypto';

const limits=new Map([
 ['image/jpeg',1048576],
 ['application/pdf',5242880],
 ['video/mp4',5242880]
]);

export function approvedMediaBuffer(receipt,download){
 const limit=limits.get(receipt?.mime);
 if(!limit||!Number.isInteger(receipt.size)||receipt.size<1||receipt.size>limit||
  typeof receipt.sha256!=='string'||!(/^[a-f0-9]{64}$/).test(receipt.sha256)||
  !(download instanceof Uint8Array)||download.byteLength!==receipt.size)
  throw Error('MEDIA_INTEGRITY_UNVERIFIED');
 const exact=Buffer.from(download);
 if(createHash('sha256').update(exact).digest('hex')!==receipt.sha256)
  throw Error('MEDIA_INTEGRITY_UNVERIFIED');
 return exact;
}

// Dry-run seam for the native download path. Return the verified buffers to
// the caller only after every item passes. This function has no transport.
export async function verifyNativeMediaSequence(approved,queued,download){
 if(!Array.isArray(approved)||!Array.isArray(queued)||!approved.length||
  approved.length!==queued.length||typeof download!=='function')throw Error('MEDIA_INTEGRITY_UNVERIFIED');
 const seen=new Set();
 const fields=['publicationId','revision','blockId','ordinal','storageVersion','mime','size','sha256'];
 const buffers=[];
 for(const [index,entry] of approved.entries()){
  const row=queued[index];
  if(!entry||!row||!entry.publicationId||!Number.isSafeInteger(entry.revision)||entry.revision<1||
   !Number.isSafeInteger(entry.ordinal)||entry.ordinal<1||(index>0&&entry.ordinal<=approved[index-1].ordinal)||
   !entry.blockId||seen.has(entry.blockId)||!entry.storageVersion||
   fields.some(field=>entry[field]!==row[field]))throw Error('MEDIA_INTEGRITY_UNVERIFIED');
  seen.add(entry.blockId);
  const result=await download(row);
  if(result?.storageVersion!==entry.storageVersion)throw Error('MEDIA_INTEGRITY_UNVERIFIED');
  buffers.push(approvedMediaBuffer(entry,result.bytes));
 }
 return buffers;
}
