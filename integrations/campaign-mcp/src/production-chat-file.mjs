// Native ChatGPT fileParams adapter candidate. No arbitrary URL input or default host allowlist.
const scopes=['campaigns:read','campaigns:drafts','campaigns:media'];
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[0-9a-f]{12}$/i;
const limits=Object.freeze({'image/jpeg':1048576,'application/pdf':5242880,'video/mp4':5242880});
const valid=p=>p?.environment==='production'&&p.campaignAdmin===true&&!p.revoked&&uuid.test(p.id||'')&&uuid.test(p.ownerId||'')&&Number.isFinite(p.expiresAt)&&p.expiresAt>Date.now()&&scopes.every(s=>p.scopes?.includes(s));
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
export const productionChatFileTool={
 name:'upload_campaign_file',description:'Transferir arquivo autorizado pelo usuário nesta conversa para um ticket WhatsApp, medindo o tamanho real. Não anexa ao editor, agenda ou publica. Reutilize requestId em tentativas; não invente URLs ou IDs.',
 inputSchema:object({campaignId:{type:'string',format:'uuid'},publicationId:{type:'string',format:'uuid'},blockId:{type:'string',format:'uuid'},requestId:{type:'string',format:'uuid'},revision:{type:'integer',minimum:0},mime:{enum:['image/jpeg','application/pdf','video/mp4']},name:{type:'string',minLength:1,maxLength:160},guideVersion:{type:'string'},guideReceipt:{type:'string'},file:object({download_url:{type:'string'},file_id:{type:'string'},mime_type:{type:'string'},file_name:{type:'string'}},['download_url','file_id'])}),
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
function allowedPaths(paths,origins){
 if(!paths||typeof paths!=='object'||Array.isArray(paths)||Object.keys(paths).length!==origins.size)return null;
 const result=new Map();
 for(const origin of origins){
  if(!Object.hasOwn(paths,origin)||!Array.isArray(paths[origin])||!paths[origin].length||paths[origin].length>8||
   paths[origin].some(path=>typeof path!=='string'||!/^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\/?$/.test(path)))return null;
  result.set(origin,paths[origin]);
 }
 return result;
}
export function createProductionChatFileUpload({enabled=false,approvedOrigins,approvedPaths,productionOriginals=false,runtime,request=fetch}={}){
 if(!enabled)return undefined;
 const origins=allowedOrigins(approvedOrigins);
 const paths=origins&&allowedPaths(approvedPaths,origins);
 if(!paths||typeof runtime?.authorizeCurrent!=='function'||typeof runtime?.transfer?.issue!=='function'||typeof runtime?.transfer?.status!=='function'||typeof runtime?.transfer?.upload!=='function')return undefined;
 return async(principal,args,guideVersion,receipts)=>{
  if(!valid(principal)||await runtime.authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  const required=['campaignId','publicationId','blockId','requestId','revision','mime','name','guideVersion','guideReceipt','file'];
  if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).length!==required.length||!required.every(k=>Object.hasOwn(args,k))||![args.campaignId,args.publicationId,args.blockId,args.requestId].every(v=>typeof v==='string'&&uuid.test(v))||!Number.isSafeInteger(args.revision)||args.revision<0||typeof args.name!=='string'||!args.name.trim()||args.name.length>160||/[\x00-\x1f/\\]/.test(args.name))throw Error('INVALID_MEDIA');
  if(args.guideVersion!==guideVersion||!await receipts?.verify(principal,args.guideReceipt).catch(()=>false))throw Error('GUIDE_REFRESH_REQUIRED');
  const file=args.file;
  if(!file||typeof file!=='object'||Array.isArray(file)||Object.keys(file).some(k=>!['download_url','file_id','mime_type','file_name'].includes(k))||typeof file.file_id!=='string'||!/^file[_-][a-zA-Z0-9_-]{1,160}$/.test(file.file_id)||typeof file.download_url!=='string'||file.download_url.length>8192)throw Error('INVALID_MEDIA');
  let url;try{url=new URL(file.download_url)}catch{throw Error('INVALID_MEDIA')}
  const rawPath=file.download_url.split(/[?#]/,1)[0].slice(url.origin.length);
  if(url.protocol!=='https:'||url.username||url.password||url.hash||!origins.has(url.origin)||
   rawPath!==url.pathname||!/^\/[a-zA-Z0-9._/-]+$/.test(rawPath)||
   !paths.get(url.origin).some(path=>path.endsWith('/')?rawPath.startsWith(path)&&rawPath.length>path.length:rawPath===path))
   throw Error('FILE_SOURCE_NOT_APPROVED');
  const mime=args.mime,limit=Object.hasOwn(limits,mime)?limits[mime]:0;
  if(!limit||(!productionOriginals&&mime!=='image/jpeg')||file.mime_type!==undefined&&file.mime_type!==mime)throw Error('INVALID_MEDIA');
  if(await runtime.authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  let response;try{response=await request(url.href,{method:'GET',redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:mime},signal:AbortSignal.timeout(20000)})}catch{throw Error('FILE_UNAVAILABLE')}
  if(!response.ok||!response.body||response.redirected||response.url&&response.url!==url.href){void response.body?.cancel().catch(()=>{});throw Error('FILE_UNAVAILABLE')}
  const reader=response.body.getReader(),bytes=new Uint8Array(limit);let offset=0,timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('FILE_UNAVAILABLE')),20000)});
  try{
   const length=response.headers.get('content-length'),type=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
   if(length!==null&&(!/^[1-9][0-9]{0,7}$/.test(length)||Number(length)>limit)||type!==mime&&type!=='application/octet-stream')throw Error('INVALID_MEDIA');
   for(;;){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;if(value.length>bytes.length-offset)throw Error('INVALID_MEDIA');bytes.set(value,offset);offset+=value.length;}
   if(offset===0||length!==null&&offset!==Number(length))throw Error('INVALID_MEDIA');
  }finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
  if(await runtime.authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  const payload=bytes.slice(0,offset);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',payload)),b=>b.toString(16).padStart(2,'0')).join('');
  const ticket=await runtime.transfer.issue(principal,{channel:'whatsapp',campaignId:args.campaignId,publicationId:args.publicationId,blockId:args.blockId,requestId:args.requestId,revision:args.revision,mime,size:offset,name:args.name});
  if(ticket.ticketId!==args.requestId||ticket.mime!==mime||ticket.size!==offset)throw Error('MEDIA_NOT_VERIFIED');
  // On retry, compare bytes with the recorded hash before accepting stored status.
  if(ticket.state==='stored'){
   if(ticket.sha256!==digest)throw Error('MEDIA_NOT_VERIFIED');
   return ticket;
  }
  if(ticket.state!=='issued')throw Error('TICKET_NOT_AVAILABLE');
  if(await runtime.authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  const result=await runtime.transfer.upload(principal,ticket.ticketId,payload,mime);
  if(result.state!=='stored'||result.ticketId!==ticket.ticketId||result.sha256!==digest)throw Error('UPLOAD_UNCERTAIN');
  return result;
 };
}
