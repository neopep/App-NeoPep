// Unmounted candidate for an authorized binary client. No external URL fetching.
const BASE='/mcp/media/tickets';
const UUID='[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const ticketPath=new RegExp('^'+BASE+'/('+UUID+')$');
const limits=Object.freeze({'image/jpeg':1048576,'application/pdf':5242880,'video/mp4':5242880});
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const response=(body,status=200)=>Response.json(body,{status,headers});
const error=(code,status)=>response({error:code},status);
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const allowed=p=>p?.environment==='test'&&p.campaignAdmin===true&&!p.revoked&&Number.isFinite(p.expiresAt)&&p.expiresAt>Date.now()&&p.scopes?.includes('campaigns:read')&&p.scopes?.includes('campaigns:drafts');
async function bounded(request,size,timeout){
 const reader=request.body?.getReader();if(!reader)throw Error('INVALID_MEDIA');
 const out=new Uint8Array(size);let offset=0,timer,abort;
 const deadline=new Promise((_,reject)=>{
  timer=setTimeout(()=>reject(Error('BODY_TIMEOUT')),timeout);
  abort=()=>reject(Error('BODY_TIMEOUT'));
  request.signal.addEventListener('abort',abort,{once:true});if(request.signal.aborted)abort();
 });
 try{
  for(;;){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;
   if(offset+value.byteLength>size)throw Error('BODY_TOO_LARGE');out.set(value,offset);offset+=value.byteLength;}
  if(offset!==size)throw Error('INVALID_MEDIA');return out;
 }finally{clearTimeout(timer);request.signal.removeEventListener('abort',abort);void reader.cancel().catch(()=>{});}
}
const length=r=>{const raw=r.headers.get('content-length');return raw&&/^[1-9][0-9]{0,7}$/.test(raw)?Number(raw):0;};
export function createMediaHttpCandidate({environment,enabled=false,authorize,transfer,guideReceipts,guideVersion,channels=['whatsapp'],bodyTimeout=8000}={}){
 const active=environment==='test'&&enabled===true&&typeof authorize==='function'&&typeof transfer?.issue==='function'&&typeof transfer?.status==='function'&&typeof transfer?.upload==='function'&&typeof guideReceipts?.verify==='function'&&typeof guideVersion==='string';
 return async request=>{
  const url=new URL(request.url),match=ticketPath.exec(url.pathname),issue=url.pathname===BASE;
  if(!active||(!issue&&!match))return error('NOT_FOUND',404);
  if(url.search||request.headers.has('origin')||request.headers.has('content-encoding')||request.headers.has('transfer-encoding'))return error('FORBIDDEN',403);
  if(issue?request.method!=='POST':!['GET','PUT'].includes(request.method))return error('METHOD_NOT_ALLOWED',405);
  const token=/^Bearer ([A-Za-z0-9._~+/=-]{1,8192})$/i.exec(request.headers.get('authorization')||'')?.[1];
  if(!token)return new Response(null,{status:401,headers:{...headers,'WWW-Authenticate':'Bearer'}});
  let p;try{p=await authorize(token);}catch{return error('AUTH_UNAVAILABLE',503);}
  if(!allowed(p))return error('FORBIDDEN',403);
  try{
   if(issue){
    const n=length(request);if(request.headers.get('content-type')!=='application/json')return error('UNSUPPORTED_MEDIA',415);
    if(!n||n>4096)return error('INVALID_LENGTH',413);
    const input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await bounded(request,n,bodyTimeout)));
    if(!object(input))throw Error('INVALID_MEDIA');
    const {guideVersion:version,guideReceipt,...plan}=input;
    if(version!==guideVersion||typeof guideReceipt!=='string'||!await guideReceipts.verify(p,guideReceipt))return error('GUIDE_REFRESH_REQUIRED',403);
    if(!channels.includes(plan.channel))return error('FORBIDDEN',403);
    // Only new publication drafts are supported by the current staged writer.
    if(plan.revision!==0)return error('INVALID_MEDIA',400);
    return response(await transfer.issue(p,plan),201);
   }
   const id=match[1];
   if(request.method==='GET')return response(await transfer.status(p,id));
   const mime=request.headers.get('content-type'),n=length(request);
   if(!Object.hasOwn(limits,mime))return error('UNSUPPORTED_MEDIA',415);
   if(!n||n>limits[mime])return error('INVALID_LENGTH',413);
   const t=await transfer.status(p,id);
   if(t.state!=='issued'||t.mime!==mime||t.size!==n)return error('TICKET_NOT_AVAILABLE',409);
   const data=await bounded(request,n,bodyTimeout);
   if(!allowed(p))return error('FORBIDDEN',403);
   return response(await transfer.upload(p,id,data,mime));
  }catch(e){
   const code=e?.message;
   if(code==='BODY_TIMEOUT')return error(code,408);
   if(code==='BODY_TOO_LARGE')return error(code,413);
   if(code==='INVALID_MEDIA'||e instanceof SyntaxError||e instanceof TypeError)return error('INVALID_MEDIA',400);
   if(['FORBIDDEN','AUTH_REQUIRED','MEDIA_NOT_VERIFIED'].includes(code))return error('FORBIDDEN',403);
   if(['TICKET_NOT_AVAILABLE','UPLOAD_UNCERTAIN','REQUEST_CONFLICT'].includes(code))return error(code,409);
   return error('UPSTREAM_UNAVAILABLE',503);
  }
 };
}
