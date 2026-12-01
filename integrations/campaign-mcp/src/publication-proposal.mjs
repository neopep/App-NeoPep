const timezone='America/Sao_Paulo';
const saoPaulo=new Intl.DateTimeFormat('sv-SE',{timeZone:timezone,dateStyle:'short',timeStyle:'short'});
const encoder=new TextEncoder();

function canonical(value){
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object'){
  return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
 }
 const serialized=JSON.stringify(value);
 if(serialized===undefined)throw Error('INVALID_PROPOSAL');
 return serialized;
}

export async function preparePublicationProposal(snapshot,now=Date.now()){
 const {environment,actorId,publicationId,channel,revision,draft,destinationIds,scheduledAt=[]}=snapshot;
 if(!['teste','production'].includes(environment)||!actorId||!publicationId||
  !['app','whatsapp'].includes(channel)||!Number.isSafeInteger(revision)||revision<1||
  snapshot.status!=='draft'||!Array.isArray(draft?.blocks)||!draft.blocks.length||
  !Array.isArray(destinationIds)||!destinationIds.length||new Set(destinationIds).size!==destinationIds.length||
  destinationIds.some(id=>typeof id!=='string'||!id)||
  (channel==='whatsapp'&&destinationIds.length>30)||
  !Array.isArray(scheduledAt)||scheduledAt.length>60||
  scheduledAt.some((at,index)=>!Number.isSafeInteger(at)||at<=now||(index>0&&at<=scheduledAt[index-1])))
  throw Error('INVALID_PROPOSAL');
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(canonical({
  environment,actorId,publicationId,channel,revision,draft,destinationIds:[...destinationIds].sort(),scheduledAt,timezone
 })))),byte=>byte.toString(16).padStart(2,'0')).join('');
 return {fingerprint,timezone,revision,channel,destination_count:destinationIds.length,
  schedule:scheduledAt.map(at=>saoPaulo.format(at)),mode:scheduledAt.length?'scheduled':'immediate'};
}

// The recorded receipt must be read from a trusted confirmation store. This helper
// cannot execute a proposal. Any future executor must consume the receipt atomically.
export async function verifyPublicationConfirmation(snapshot,receipt,now=Date.now()){
 if(!receipt||!Number.isSafeInteger(receipt.expiresAt)||receipt.expiresAt<=now||
  receipt.actorId!==snapshot.actorId||receipt.environment!==snapshot.environment||receipt.consumed)
  throw Error('CONFIRMATION_REQUIRED');
 const proposal=await preparePublicationProposal(snapshot,now);
 if(proposal.fingerprint!==receipt.fingerprint)throw Error('PROPOSAL_CHANGED');
 return proposal;
}
