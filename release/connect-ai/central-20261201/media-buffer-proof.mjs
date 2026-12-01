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
