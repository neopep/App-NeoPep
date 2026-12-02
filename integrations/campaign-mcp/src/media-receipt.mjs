// Internal defense in depth: receipts must match the same canonical upload plan.
import {planUpload} from './media-plan.mjs';
export function verifyStagedReceipt(principal,receipt,ticketId,target,environment='test',productionOriginals=false){
 if(!receipt||receipt.state!=='stored_and_validated'||typeof receipt.sha256!=='string'||!/^[a-f0-9]{64}$/.test(receipt.sha256)||
  principal?.environment!==environment||principal.revoked||!principal.scopes?.includes('campaigns:read')||target?.channel!=='whatsapp'||target.revision!==0)
  throw Error('MEDIA_NOT_VERIFIED');
 if(environment==='production'&&(typeof receipt.storageVersion!=='string'||!(/^[a-zA-Z0-9_-]{1,128}$/).test(receipt.storageVersion)))
  throw Error('MEDIA_NOT_VERIFIED');
 let expected;
 try{
  expected={...planUpload(principal,{campaignId:target.campaignId,publicationId:target.publicationId,blockId:target.blockId,
   requestId:ticketId,revision:target.revision,mime:receipt.mime,size:receipt.size,name:receipt.name},environment,productionOriginals),channel:target.channel};
 }catch{throw Error('MEDIA_NOT_VERIFIED');}
 if(expected.mime==='image/jpeg'&&expected.size>1048576||Object.keys(expected).some(key=>receipt[key]!==expected[key]))
  throw Error('MEDIA_NOT_VERIFIED');
 return expected;
}
