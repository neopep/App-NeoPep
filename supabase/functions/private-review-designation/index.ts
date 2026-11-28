import {createClient} from 'npm:@supabase/supabase-js@2.80.0';
import {origins} from '../_shared/origins.ts';
const responseHeaders=(origin:string)=>({'Content-Type':'application/json','Cache-Control':'no-store',...(origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'}:{})});
// Principal authority permits only private documentary reviewer assignment.
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 const origin=req.headers.get('Origin')||'',headers=responseHeaders(origins().includes(origin)?origin:''),out=(status:number,data:object)=>Response.json(data,{status,headers:{...headers,'Cache-Control':'no-store'}});
 if(!origins().includes(origin))return out(403,{error:'origin_not_allowed'});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return out(405,{error:'method'});
 try{
  const token=req.headers.get('Authorization')?.replace(/^Bearer /i,'');if(!token)return out(401,{error:'authentication_required'});
  const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:identity,error}=await client.auth.getUser(token);
  if(error||!identity.user)return out(401,{error:'invalid_session'});
  const allowed=(Deno.env.get('NEO_AUTH_ADMIN_IDS')||'').split(',').map(s=>s.trim()).filter(Boolean);
  if(!allowed.includes(identity.user.id))return out(403,{error:'principal_administrator_required'});
  // Decode claims only after verification by Auth; database checks exact live session.
  let session:string;
  try{
   const payload=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
   const claims=JSON.parse(atob(payload.padEnd(Math.ceil(payload.length/4)*4,'=')));
   if(claims.sub!==identity.user.id||typeof claims.session_id!=='string'||!uuid.test(claims.session_id))return out(401,{error:'invalid_session'});
   session=claims.session_id;
  }catch{return out(401,{error:'invalid_session'});}
  const raw=await req.text();if(raw.length>1024)return out(413,{error:'request_too_large'});
  let body;try{body=JSON.parse(raw)}catch{return out(400,{error:'invalid_json'})}
  if(!body||typeof body!=='object'||!['status','set','options'].includes(body.action))return out(400,{error:'invalid_action'});
  if(body.action==='set'&&(!(body.target===null||(typeof body.target==='string'&&uuid.test(body.target)))||typeof body.expected!=='string'||!/^\d{1,18}$/.test(body.expected)))return out(400,{error:'invalid_assignment'});
  const result=await client.rpc('neo_private_review_designation_session',{p_actor:identity.user.id,p_session:session,p_action:body.action,p_target:body.action==='set'?body.target:null,p_expected:body.action==='set'?body.expected:null});
  if(result.error)return out(result.error.code==='42501'?403:result.error.code==='22023'?409:503,{error:'assignment_unavailable_read_again'});
  return out(200,result.data);
 }catch{return out(503,{error:'assignment_unavailable_read_again'});}
});
