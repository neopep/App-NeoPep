// Candidate authenticated binary transport. No generic URL fetch, public storage or dispatch.
const origin='https://connect.neopep.com.br';
const scope=['campaigns:read','campaigns:drafts','campaigns:media'];
const limits=Object.freeze({'image/jpeg':1048576,'application/pdf':5242880,'video/mp4':5242880});
const route=/^\/media\/v1\/tickets\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?:\/(content))?$/i;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(body,status)=>Response.json(body,{status,headers});
const fail=(code,status)=>json({error:code},status);
const valid=p=>p?.environment==='production'&&p.campaignAdmin===true&&!p.revoked&&Number.isFinite(p.expiresAt)&&p.expiresAt>Date.now()&&scope.every(s=>p.scopes?.includes(s));
async function readExact(req,length){
 if(!req.body)throw Error('INVALID_MEDIA');
 const reader=req.body.getReader(),bytes=new Uint8Array(length);let off=0,timer;
 const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('BODY_TIMEOUT')),15000);});
 try{
  for(;;){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;if(value.length>length-off)throw Error('INVALID_MEDIA');bytes.set(value,off);off+=value.length;}
  if(off!==length)throw Error('INVALID_MEDIA');
  return bytes;
 }finally{clearTimeout(timer);void reader.cancel().catch(()=>{});}
}
export function createProductionMediaHttp({enabled=false,productionOriginals=false,authorize,transfer}={}){
 if(!enabled)return undefined;
 if(typeof authorize!=='function'||typeof transfer?.status!=='function'||typeof transfer?.upload!=='function')throw Error('INVALID_CONFIGURATION');
 return async req=>{
  const url=new URL(req.url);if(!url.pathname.startsWith('/media/v1/'))return null;
  const match=route.exec(url.pathname);
  if(url.origin!==origin||url.search||!match)return fail('NOT_FOUND',404);
  // Native clients only. No permissive CORS or ambient browser cookies.
  if(req.headers.has('origin')||req.headers.has('cookie'))return fail('FORBIDDEN',403);
  const token=/^Bearer ([A-Za-z0-9._~+/=-]{1,8192})$/i.exec(req.headers.get('authorization')||'')?.[1];
  if(!token)return fail('AUTH_REQUIRED',401);
  let p;try{p=await authorize(token);}catch{return fail('AUTH_UNAVAILABLE',503);}
  if(!valid(p))return fail('FORBIDDEN',403);
  const id=match[1].toLowerCase(),upload=Boolean(match[2]);
  if((upload&&req.method!=='PUT')||(!upload&&req.method!=='GET'))return new Response(null,{status:405,headers:{...headers,Allow:upload?'PUT':'GET'}});
  try{
   const t=await transfer.status(p,id);
   if(!upload)return json(t,200);
   const mime=req.headers.get('content-type')||'',raw=req.headers.get('content-length')||'',size=Number(raw);
   if(t?.state!=='issued')return fail('TICKET_NOT_AVAILABLE',409);
   if(!Object.hasOwn(limits,mime)||(!productionOriginals&&mime!=='image/jpeg')||!(/^[1-9][0-9]{0,7}$/).test(raw)||!Number.isSafeInteger(size)||size>limits[mime]||size!==t.size||mime!==t.mime||req.headers.has('content-encoding'))return fail('INVALID_MEDIA',400);
   const bytes=await readExact(req,size);
   // Reauthorize after reading; the transfer also rechecks each broker/storage step.
   const fresh=await authorize(token);
   if(!valid(fresh)||fresh.id!==p.id||fresh.ownerId!==p.ownerId)return fail('FORBIDDEN',403);
   return json(await transfer.upload(fresh,id,bytes,mime),200);
  }catch(e){
   const errors={FORBIDDEN:403,AUTH_REQUIRED:401,INVALID_MEDIA:400,BODY_TIMEOUT:408,TICKET_NOT_AVAILABLE:409,MEDIA_NOT_VERIFIED:409,UPLOAD_UNCERTAIN:503};
   const code=Object.hasOwn(errors,e?.message)?e.message:'UPSTREAM_UNAVAILABLE';
   return fail(code,errors[code]??503);
  }
 };
}
