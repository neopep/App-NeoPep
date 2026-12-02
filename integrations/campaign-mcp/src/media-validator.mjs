// Private VPC adapter with separate, explicit Production JPEG configuration.
import {createMediaTransfer,createNativeMediaStorage} from './media-transfer.mjs';
import {createMediaBrokerClient} from './media-broker.mjs';
import {productionProfile,testProfile} from './environments.mjs';

const POLICY='neopep-media-validation-v1';
const LIMITS=Object.freeze({'image/jpeg':1048576,'application/pdf':5242880,'video/mp4':5242880});
const RECEIPT_LIMIT=2048;
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');

export function createMediaValidator(binding,secret,environment='test',productionOriginals=false){
 if(typeof binding?.fetch!=='function'||typeof secret!=='string'||!/^[a-f0-9]{64}$/.test(secret))return undefined;
 return async(plan,bytes)=>{
  const mime=plan?.mime,limit=Object.hasOwn(LIMITS,mime)?LIMITS[mime]:0;
  if(plan?.environment!==environment||environment==='production'&&mime!=='image/jpeg'&&!productionOriginals||!(bytes instanceof Uint8Array)||!limit||!bytes.length||bytes.length>limit||plan.size!==bytes.length)return false;
  try{
   const copy=Uint8Array.from(bytes),sha256=await hash(copy);
   const response=await binding.fetch(new Request(environment==='production'?'http://127.0.0.1:8790/validate':'http://127.0.0.1:8788/validate',{
    method:'POST',headers:{'Content-Type':mime,'x-neo-validation-policy':POLICY,Authorization:'Bearer '+secret},
    body:copy,redirect:'manual',signal:AbortSignal.timeout(30000)
   }));
   if(response.status!==200||!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'){
    await response.body?.cancel().catch(()=>{});return false;
   }
   const reader=response.body.getReader(),buf=new Uint8Array(RECEIPT_LIMIT);
   let off=0;
   try{
    for(;;){const {done,value}=await reader.read();if(done)break;if(off+value.length>buf.length)return false;buf.set(value,off);off+=value.length;}
   }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,off)));
   const expected={policy:POLICY,mime,size:copy.length,sha256,valid:true,fullParse:true,contentSafety:true};
   return v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===Object.keys(expected).length&&Object.entries(expected).every(([k,val])=>Object.hasOwn(v,k)&&v[k]===val);
  }catch{return false;}
 };
}

// No public route; use existing broker, ownership checks and private Storage.
// Missing validator configuration must not disable unrelated text operations.
export function createPrivateMediaTransfer({profile,env,enableDrafts,call,sessionFor,authorizeCurrent,request=fetch,productionApp=false,readCopySource}){
 const environment=profile?.name;
 const production=environment==='production';
 const expected=production?productionProfile:testProfile;
 if(environment!==expected.name||profile.project!==expected.project||profile.supabaseOrigin!==expected.supabaseOrigin||
    (production&&env.NEO_CONNECT_AI_PRODUCTION_JPEG!=='1')||
    enableDrafts!==true||env.NEO_CONNECT_AI_MEDIA!=='1'||env.NEO_CONNECT_AI_DRAFTS!=='1'||env.NEO_CONNECT_AI_ENABLED!=='1')return undefined;
 const productionOriginals=production&&env.NEO_CONNECT_AI_PRODUCTION_ORIGINALS==='1';
 const validateFull=createMediaValidator(production?env.PRODUCTION_PRIVATE_VALIDATOR:env.PRIVATE_VALIDATOR,
  production?env.NEO_CONNECT_AI_PRODUCTION_VALIDATOR_SECRET:env.NEO_CONNECT_AI_VALIDATOR_SECRET,environment,productionOriginals);
 if(!validateFull)return undefined;
 return createMediaTransfer({
  broker:createMediaBrokerClient(call),
  storage:createNativeMediaStorage({publishableKey:env.NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY,sessionFor,request,profile,productionOriginals,productionApp}),
  authorizeCurrent,validateFull,environment,productionOriginals,productionApp,readCopySource
 });
}
