// Native ChatGPT fileParams adapter candidate. No arbitrary URL input or default host allowlist.
const scopes=['campaigns:read','campaigns:drafts','campaigns:media'];
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[0-9a-f]{12}$/i;
const limits=Object.freeze({'image/jpeg':1048576,'application/pdf':5242880,'video/mp4':5242880});
const valid=p=>p?.environment==='production'&&p.campaignAdmin===true&&!p.revoked&&uuid.test(p.id||'')&&uuid.test(p.ownerId||'')&&Number.isFinite(p.expiresAt)&&p.expiresAt>Date.now()&&scopes.every(s=>p.scopes?.includes(s));
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
export const productionChatFileTool={
 name:'upload_campaign_file',description:'Transferir um arquivo autorizado pelo usuário nesta conversa para um ticket existente do WhatsApp. Não anexa ao editor, agenda ou publica. Não inventar URLs ou IDs.',
 inputSchema:object({ticketId:{type:'string',format:'uuid'},guideVersion:{type:'string'},guideReceipt:{type:'string'},file:object({download_url:{type:'string'},file_id:{type:'string'},mime_type:{type:'string'},file_name:{type:'string'}},['download_url','file_id'])}),
 outputSchema:object({ticketId:{type:'string'},state:{type:'string'},mime:{type:'string'},size:{type:'integer'},expiresAt:{type:'string'},sha256:{type:'string'}},['ticketId','state','mime','size','expiresAt']),
 annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
 _meta:{'openai/fileParams':['file']}
};
function allowedOrigins(origins){
 if(!Array.isArray(origins)||!origins.length||origins.length>8)return null;
 const out=new Set();
 for(const raw of origins){
  if(typeof raw!=='string')return null;
  let u;try{u=new URL(raw)}catch{return null}
  // Exact administrator-configured HTTPS origins; no wildcard, userinfo or IP literals.
  if(u.origin!==raw||u.protocol!=='https:'||u.port||u.username||u.password||!/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname))return null;
  out.add(u.origin);
 }
 return out;
}
export function createProductionChatFileUpload({enabled=false,approvedOrigins,productionOriginals=false,runtime,request=fetch}={}){
 if(!enabled)return undefined;
 const origins=allowedOrigins(approvedOrigins);
 if(!origins||typeof runtime?.authorizeCurrent!=='function'||typeof runtime?.transfer?.status!=='function'||typeof runtime?.transfer?.upload!=='function')return undefined;
 return async(principal,args,guideVersion,receipts)=>{
  if(!valid(principal)||await runtime.authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==4||!['ticketId','guideVersion','guideReceipt','file'].every(k=>Object.hasOwn(args,k))||!uuid.test(args.ticketId||''))throw Error('INVALID_MEDIA');
  if(args.guideVersion!==guideVersion||!await receipts?.verify(principal,args.guideReceipt).catch(()=>false))throw Error('GUIDE_REFRESH_REQUIRED');
  const file=args.file;
  if(!file||typeof file!=='object'||Array.isArray(file)||Object.keys(file).some(k=>!['download_url','file_id','mime_type','file_name'].includes(k))||typeof file.file_id!=='string'||!/^file[_-][a-zA-Z0-9_-]{1,160}$/.test(file.file_id)||typeof file.download_url!=='string'||file.download_url.length>8192)throw Error('INVALID_MEDIA');
  let url;try{url=new URL(file.download_url)}catch{throw Error('INVALID_MEDIA')}
  if(url.protocol!=='https:'||url.username||url.password||url.hash||!origins.has(url.origin))throw Error('FILE_SOURCE_NOT_APPROVED');
  const ticket=await runtime.transfer.status(principal,args.ticketId);
  if(ticket.state!=='issued')throw Error('TICKET_NOT_AVAILABLE');
  const mime=ticket.mime,limit=Object.hasOwn(limits,mime)?limits[mime]:0;
  if(!limit||(!productionOriginals&&mime!=='image/jpeg')||!Number.isSafeInteger(ticket.size)||ticket.size<1||ticket.size>limit||file.mime_type!==undefined&&file.mime_type!==mime)throw Error('INVALID_MEDIA');
  if(await runtime.authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  let response;try{response=await request(url.href,{method:'GET',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:mime},signal:AbortSignal.timeout(20000)})}catch{throw Error('FILE_UNAVAILABLE')}
  if(!response.ok||!response.body||response.redirected||response.url&&response.url!==url.href){void response.body?.cancel().catch(()=>{});throw Error('FILE_UNAVAILABLE')}
  const reader=response.body.getReader(),bytes=new Uint8Array(ticket.size);let offset=0,timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('FILE_UNAVAILABLE')),20000)});
  try{
   const length=response.headers.get('content-length'),type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
   if(length!==null&&length!==String(ticket.size)||type!==mime&&type!=='application/octet-stream')throw Error('INVALID_MEDIA');
   for(;;){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;if(value.length>bytes.length-offset)throw Error('INVALID_MEDIA');bytes.set(value,offset);offset+=value.length;}
   if(offset!==bytes.length)throw Error('INVALID_MEDIA');
  }finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
  if(await runtime.authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  // Same validator, atomic ticket claim and native Storage verification as binary PUT.
  return runtime.transfer.upload(principal,args.ticketId,bytes,mime);
 };
}
