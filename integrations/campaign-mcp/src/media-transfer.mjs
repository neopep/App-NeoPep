// Teste only. Trusted binary transport, not a public MCP route.
// Require a real format validator: magic bytes alone never authorize storage.
import {planUpload,inspectUpload} from './media-plan.mjs';
import {productionProfile,testProfile} from './environments.mjs';
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[0-9a-f]{12}$/i.test(v);
const allowed=(p,environment)=>['test','production'].includes(environment)&&p?.environment===environment&&p.campaignAdmin===true&&!p.revoked&&uuid(p.id)&&uuid(p.ownerId)&&p.scopes?.includes('campaigns:read')&&p.scopes?.includes('campaigns:drafts');
const publicTicket=t=>({ticketId:t.ticketId,state:t.state,mime:t.mime,size:t.size,expiresAt:t.expiresAt,...(t.state==='stored'?{sha256:t.sha256}:{})});
const version=v=>typeof v==='string'&&v.length>0&&v.length<=128&&/^[a-zA-Z0-9_-]+$/.test(v);
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
export function stagedPlan(p,input,environment='test',productionOriginals=false,productionApp=false){
 if(!allowed(p,environment))throw Error('FORBIDDEN');
 if(!input||!['app','whatsapp'].includes(input.channel))throw Error('INVALID_MEDIA');
 const {channel,...fields}=input;
 if(channel==='app'){
  if(environment==='production'&&!productionApp)throw Error('INVALID_MEDIA');
  if(environment==='production'&&(!p.scopes.includes('campaigns:media')||!p.scopes.includes('campaigns:app-drafts')))
   throw Error('FORBIDDEN');
  if(environment==='test'&&fields.mime!=='image/jpeg')throw Error('INVALID_MEDIA');
 }
 if(fields.mime==='image/jpeg'&&fields.size>1048576)throw Error('INVALID_MEDIA');
 const plan=planUpload(p,fields,environment,productionOriginals);
 return {...plan,channel};
}
function verifiedPlan(p,t,id,environment,productionOriginals,productionApp){
 if(!t||t.ticketId!==id||t.requestId!==id||t.connectionId!==p.id||t.ownerId!==p.ownerId||!Number.isFinite(Date.parse(t.expiresAt))||Date.parse(t.expiresAt)<=Date.now())throw Error('MEDIA_NOT_VERIFIED');
 const expected=stagedPlan(p,{channel:t.channel,campaignId:t.campaignId,publicationId:t.publicationId,blockId:t.blockId,requestId:id,revision:t.revision,mime:t.mime,size:t.size,name:t.name},environment,productionOriginals,productionApp);
 if(t.bucket!==expected.bucket||t.path!==expected.path||t.blockType!==expected.blockType)throw Error('MEDIA_NOT_VERIFIED');
 return expected;
}
export function createMediaTransfer({broker,storage,authorizeCurrent,validateFull,environment='test',productionOriginals=false,productionApp=false,readCopySource}){
 if(typeof authorizeCurrent!=='function'||typeof validateFull!=='function'||!broker||!storage)throw Error('INVALID_CONFIGURATION');
 const gate=async p=>{if(!allowed(p,environment)||await authorizeCurrent(p)!==true)throw Error('FORBIDDEN');};
 const transfer = {
  async issue(p,input){
   await gate(p);const plan=stagedPlan(p,input,environment,productionOriginals,productionApp);
   const t=await broker.ticket(p,plan.requestId,'issue',{channel:plan.channel,campaignId:plan.campaignId,publicationId:plan.publicationId,blockId:plan.blockId,revision:plan.revision,mime:plan.mime,size:plan.size,name:plan.name});
   const issuedPlan=verifiedPlan(p,t,plan.requestId,environment,productionOriginals,productionApp);
   if(JSON.stringify(issuedPlan)!==JSON.stringify(plan))throw Error('MEDIA_NOT_VERIFIED');
   return publicTicket(t);
  },
  async status(p,id){
   await gate(p);if(!uuid(id))throw Error('INVALID_MEDIA');
   const t=await broker.ticket(p,id,'inspect',{});verifiedPlan(p,t,id,environment,productionOriginals,productionApp);return publicTicket(t);
  },
  async upload(p,id,bytes,mime){
   // Snapshot synchronously, before any awaited authorization or broker call.
   // Bound allocation before copying; the exact MIME and size are checked against the ticket.
   if(!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>5242880)throw Error('INVALID_MEDIA');
   const content=new Uint8Array(bytes);
   await gate(p);if(!uuid(id))throw Error('INVALID_MEDIA');
   const t=await broker.ticket(p,id,'inspect',{}),plan=verifiedPlan(p,t,id,environment,productionOriginals,productionApp);
   if(t.state!=='issued')throw Error('TICKET_NOT_AVAILABLE');
   const checked=await inspectUpload(plan,content,mime);
   // The validator receives a separate copy and cannot retain a reference to storage bytes.
   const validationBytes=new Uint8Array(content);
   if(await validateFull(Object.freeze({...plan}),validationBytes)!==true)throw Error('INVALID_MEDIA');
   if(await hash(validationBytes)!==checked.sha256||await hash(content)!==checked.sha256)throw Error('INVALID_MEDIA');
   await gate(p);
   const claim=await broker.ticket(p,id,'claim',{});
   const claimedPlan=verifiedPlan(p,claim,id,environment,productionOriginals,productionApp);
   if(JSON.stringify(claimedPlan)!==JSON.stringify(plan))throw Error('MEDIA_NOT_VERIFIED');
   if(claim.state!=='uploading'||!uuid(claim.leaseId))throw Error('TICKET_NOT_AVAILABLE');
   try{
    await gate(p);
    await storage.put(p,plan,content);
    await gate(p);
    const observed=await broker.ticket(p,id,'observe',{leaseId:claim.leaseId});
    const observedPlan=verifiedPlan(p,observed,id,environment,productionOriginals,productionApp);
    if(JSON.stringify(observedPlan)!==JSON.stringify(plan)||observed.state!=='uploading'||!version(observed.storageVersion))throw Error('MEDIA_NOT_VERIFIED');
    const stored=await storage.read(p,plan);
    if(!(stored instanceof Uint8Array)||stored.length!==plan.size||await hash(stored)!==checked.sha256)throw Error('MEDIA_NOT_VERIFIED');
    await gate(p);
    const done=await broker.ticket(p,id,'finish',{leaseId:claim.leaseId,state:'stored',sha256:checked.sha256,storageVersion:observed.storageVersion});
    const finishedPlan=verifiedPlan(p,done,id,environment,productionOriginals,productionApp);
    if(JSON.stringify(finishedPlan)!==JSON.stringify(plan)||done.state!=='stored'||done.sha256!==checked.sha256||done.storageVersion!==observed.storageVersion)throw Error('MEDIA_NOT_VERIFIED');
    return publicTicket(done);
   }catch{
    try{await broker.ticket(p,id,'finish',{leaseId:claim.leaseId,state:'uncertain'});}catch{}
    throw Error('UPLOAD_UNCERTAIN');
   }
  },
  async resolve(p,id,target){
   await gate(p);if(!uuid(id)||!target||typeof target!=='object')throw Error('INVALID_MEDIA');
   const t=await broker.ticket(p,id,'inspect',{}),plan=verifiedPlan(p,t,id,environment,productionOriginals,productionApp);
   if(t.state!=='stored'||!version(t.storageVersion)||!/^[a-f0-9]{64}$/.test(t.sha256)||['channel','campaignId','publicationId','blockId','revision'].some(k=>target[k]!==plan[k]))throw Error('MEDIA_NOT_VERIFIED');
   const stored=await storage.read(p,plan);
   if(!(stored instanceof Uint8Array)||stored.length!==plan.size||await hash(stored)!==t.sha256)throw Error('MEDIA_NOT_VERIFIED');
   await gate(p);
   const confirmed=await broker.ticket(p,id,'inspect',{});
   if(JSON.stringify(verifiedPlan(p,confirmed,id,environment,productionOriginals,productionApp))!==JSON.stringify(plan)||confirmed.state!=='stored'||confirmed.storageVersion!==t.storageVersion||confirmed.sha256!==t.sha256)throw Error('MEDIA_NOT_VERIFIED');
   await gate(p);
   return {...plan,state:'stored_and_validated',sha256:t.sha256,storageVersion:t.storageVersion};
  },
  // Internal copy seam for a reserved destination draft. No direct Storage copy
  // or caller-supplied path: validate both bindings and write a fresh object.
  async copyBoundMedia(p,sourceId,sourceTarget,destination){
   if(!uuid(sourceId)||!uuid(destination?.requestId)||sourceId===destination.requestId||
    sourceTarget?.channel===destination.channel)throw Error('INVALID_MEDIA');
   await gate(p);
   async function loadSource(){
    if(typeof readCopySource!=='function')return transfer.resolve(p,sourceId,sourceTarget);
    const receipt=await readCopySource(p,sourceId,sourceTarget);
    if(receipt?.ticketId!==sourceId||receipt.revision!==sourceTarget.revision||
     !Number.isSafeInteger(receipt.uploadRevision)||receipt.uploadRevision<0||
     !version(receipt.storageVersion)||!/^[a-f0-9]{64}$/.test(receipt.sha256))throw Error('MEDIA_NOT_VERIFIED');
    const plan=stagedPlan(p,{...sourceTarget,revision:receipt.uploadRevision,requestId:sourceId,
     mime:receipt.mime,size:receipt.size,name:receipt.name},environment,productionOriginals,productionApp);
    return {...plan,storageVersion:receipt.storageVersion,sha256:receipt.sha256};
   }
   const source=await loadSource();
   const request={...destination,mime:source.mime,size:source.size,name:source.name};
   const issued=await transfer.issue(p,request);
   if(issued.state==='stored'){
    const saved=await transfer.resolve(p,request.requestId,request);
    if(saved.sha256!==source.sha256)throw Error('MEDIA_NOT_VERIFIED');
    return saved;
   }
   if(issued.state!=='issued')throw Error('TICKET_NOT_AVAILABLE');
   const bytes=new Uint8Array(await storage.read(p,source));
   if(bytes.length!==source.size||await hash(bytes)!==source.sha256)throw Error('MEDIA_NOT_VERIFIED');
   const current=await loadSource();
   if(current.storageVersion!==source.storageVersion||current.sha256!==source.sha256)throw Error('MEDIA_NOT_VERIFIED');
   await transfer.upload(p,request.requestId,bytes,source.mime);
   return transfer.resolve(p,request.requestId,request);
  }
 };
 return transfer;
}
export function createNativeMediaStorage({publishableKey,sessionFor,request=fetch,profile=testProfile,productionOriginals=false,productionApp=false}){
 const environment=profile?.name;
 const expectedProfile=environment==='production'?productionProfile:testProfile;
 if(environment!==expectedProfile.name||profile.project!==expectedProfile.project||profile.supabaseOrigin!==expectedProfile.supabaseOrigin||!publishableKey||typeof sessionFor!=='function')throw Error('INVALID_CONFIGURATION');
 async function context(p,plan){
  if(!allowed(p,environment)||plan.environment!==environment||plan.ownerId!==p.ownerId||plan.connectionId!==p.id||!uuid(plan.requestId))throw Error('FORBIDDEN');
  const expected=stagedPlan(p,{channel:plan.channel,campaignId:plan.campaignId,publicationId:plan.publicationId,blockId:plan.blockId,requestId:plan.requestId,revision:plan.revision,mime:plan.mime,size:plan.size,name:plan.name},environment,productionOriginals,productionApp);
  if(plan.path!==expected.path||plan.bucket!==expected.bucket)throw Error('INVALID_MEDIA');
  const token=await sessionFor(p.id,p.ownerId);if(!token)throw Error('AUTH_REQUIRED');
  const headers={apikey:publishableKey,Authorization:'Bearer '+token};
  const identity=await request(profile.supabaseOrigin+'/auth/v1/user',{headers,redirect:'manual',signal:AbortSignal.timeout(5000)});
  if(!identity.ok||(await identity.json()).id!==p.ownerId)throw Error('FORBIDDEN');
  const suffix=plan.bucket+'/'+plan.path.split('/').map(encodeURIComponent).join('/');
  return {headers,suffix};
 }
 return {
  async put(p,plan,bytes){
   if(!(bytes instanceof Uint8Array)||bytes.length!==plan.size)throw Error('INVALID_MEDIA');
   const {headers,suffix}=await context(p,plan);
   const r=await request(profile.supabaseOrigin+'/storage/v1/object/'+suffix,{method:'POST',headers:{...headers,'Content-Type':plan.mime,'x-upsert':'false','Cache-Control':'no-store'},body:bytes,redirect:'manual',signal:AbortSignal.timeout(20000)});
   if(!r.ok)throw Error('UPLOAD_UNCERTAIN');
  },
  async read(p,plan){
   const {headers,suffix}=await context(p,plan);
   const r=await request(profile.supabaseOrigin+'/storage/v1/object/authenticated/'+suffix,{headers,redirect:'manual',signal:AbortSignal.timeout(20000)});
   if(!r.ok||!r.body)throw Error('MEDIA_NOT_VERIFIED');
   const reader=r.body.getReader(),out=new Uint8Array(plan.size);let offset=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;if(offset+value.length>out.length)throw Error('MEDIA_NOT_VERIFIED');out.set(value,offset);offset+=value.length;}}finally{await reader.cancel().catch(()=>{});}
   if(offset!==out.length)throw Error('MEDIA_NOT_VERIFIED');return out;
  }
 };
}
