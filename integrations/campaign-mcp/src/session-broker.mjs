import {connectionScope,productionScopePolicy,READ_SCOPE} from './scopes.mjs';
import {createMediaBroker} from './media-broker.mjs';
import {createDraftJobBroker} from './draft-job-broker.mjs';
import {testProfile} from './environments.mjs';
import postgres from 'postgres';
import {decodeJwt} from 'jose';
import {createNeoSession} from './neo-session.mjs';

const encoder=new TextEncoder(),decoder=new TextDecoder();
const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
const unhex=value=>Uint8Array.from(value.match(/../g),byte=>parseInt(byte,16));
function containsStepUp(token){
 const {aal,amr}=decodeJwt(token);
 return aal==='aal2'||(Array.isArray(amr)&&amr.some(entry=>['totp','mfa/totp'].includes(entry?.method)));
}
const liveConnection=row=>row&&!row.revoked_at&&Date.parse(row.expires_at)>Date.now();

export async function openSessionBroker(env,request=fetch,connect=postgres,profile=testProfile){
 const keyHex=env.NEO_CONNECT_AI_SESSION_KEY;
 if(!/^[a-fA-F0-9]{64}$/.test(keyHex||'')||!env.NEO_CONNECT_AI_DB?.connectionString)throw Error('BROKER_CONFIGURATION');
 const key=await crypto.subtle.importKey('raw',unhex(keyHex),'AES-GCM',false,['encrypt','decrypt']);
 const sql=connect(env.NEO_CONNECT_AI_DB.connectionString,{max:1,prepare:false,connect_timeout:5,fetch_types:false});
 async function verifyDatabase(){
  const [row]=await sql`select project_ref from neo_private.connect_ai_environment`;
  if(row?.project_ref!==profile.project)throw Error('BROKER_ENVIRONMENT_MISMATCH');
 }
 async function draftsAllowed(){
  if(profile.name!=='test'||env.NEO_CONNECT_AI_DRAFTS!=='1')return false;
  const [row]=await sql`select drafts_enabled from neo_private.connect_ai_environment where project_ref=${profile.project}`;
  return row?.drafts_enabled===true;
 }
 const verify=createNeoSession({publishableKey:env.NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY,request,profile});
 const aad=(id,ownerId)=>encoder.encode(JSON.stringify([id,ownerId]));
 const criticalCandidate=profile.name==='production'&&env.NEO_CONNECT_AI_CRITICAL_OAUTH==='1';
 async function criticalGates(){
  if(!criticalCandidate)return null;
  const [row]=await sql`select drafts_enabled,media_enabled,app_read_enabled,app_drafts_enabled,
   critical_manage_enabled,critical_publish_enabled,critical_control_enabled
   from neo_private.connect_ai_environment where project_ref=${profile.project}`;
  if(!row)return null;
  return {'campaigns:drafts':row.drafts_enabled===true,'campaigns:media':row.media_enabled===true,
   'campaigns:app-drafts':row.app_read_enabled===true&&row.app_drafts_enabled===true,
   'campaigns:manage':row.critical_manage_enabled===true,'campaigns:publish':row.critical_publish_enabled===true,
   'connect:control':row.critical_control_enabled===true};
 }
 async function getConnection(id){
  const [row]=criticalCandidate||profile.name==='test'&&env.NEO_CONNECT_AI_DRAFTS==='1'
   ?await sql`select id,owner_id,client_id,expires_at,revoked_at,to_json(scopes) as scopes from neo_private.connect_ai_connections where id=${id}`
   :await sql`select id,owner_id,client_id,expires_at,revoked_at from neo_private.connect_ai_connections where id=${id}`;
  return row;
 }
 async function readSession(id,ownerId){
  const [row]=await sql`select s.iv,s.ciphertext from neo_private.connect_ai_sessions s
   join neo_private.connect_ai_connections c on c.id=s.connection_id
   where s.connection_id=${id} and c.owner_id=${ownerId} and c.revoked_at is null
   and s.expires_at>now() and c.expires_at>now()`;
  if(!row)return null;
  const token=decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unhex(row.iv),additionalData:aad(id,ownerId)},key,unhex(row.ciphertext)));
  return profile.name==='test'&&containsStepUp(token)?null:token;
 }
 async function authorizedDraftConnection(id,ownerId){
  if(profile.name!=='test'||!await draftsAllowed())return false;
  const row=await getConnection(id);
  if(!liveConnection(row)||row.owner_id!==ownerId||!row.scopes?.includes('campaigns:drafts')||!row.scopes?.includes('campaigns:read'))return false;
  const token=await readSession(id,ownerId);
  if(!token)return false;
  const checked=await verify(token,'inspect',{id});
  return checked.ownerId===ownerId&&checked.data?.id===id&&!checked.data.revoked_at&&checked.data.scopes?.includes('campaigns:drafts')===true;
 }
 const jobBroker=createDraftJobBroker({sql,authorize:async(id,ownerId)=>env.NEO_CONNECT_AI_JOBS==='1'&&await authorizedDraftConnection(id,ownerId)});
 const mediaBroker=createMediaBroker({sql,authorize:async(id,ownerId)=>env.NEO_CONNECT_AI_MEDIA==='1'&&await authorizedDraftConnection(id,ownerId)});
 return {
  verifyDatabase,draftsAllowed,
  close:()=>sql.end({timeout:2}),
  async fetch(req){
   const p=new URL(req.url).pathname;
   const d=await req.json();
   let result=null;
   if(p.startsWith('/jobs/'))return jobBroker(p,d);
   if(p==='/media/ticket')return mediaBroker(d);
   if(p==='/environment/drafts'){
    result=await draftsAllowed();
   }else if(p==='/environment/critical-oauth'){
    result=await criticalGates();
   }else if(p==='/consent/claim'){
    const digest=hex(await crypto.subtle.digest('SHA-256',encoder.encode(d.proof)));
    await sql`delete from neo_private.connect_ai_consent_claims where expires_at<now()`;
    const rows=await sql`insert into neo_private.connect_ai_consent_claims (proof,expires_at)
     values (${digest},now()+interval '2 minutes') on conflict do nothing returning proof`;
    result=rows.length===1;
   }else if(p==='/session/bind'){
    if((profile.name==='test'||criticalCandidate)&&containsStepUp(d.token))return Response.json(false);
    const expiry=new Date(decodeJwt(d.token).exp*1000);
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(d.id,d.ownerId)},key,encoder.encode(d.token));
    await sql`delete from neo_private.connect_ai_sessions s using neo_private.connect_ai_connections c
     where s.connection_id=c.id and (s.expires_at<=now() or c.revoked_at is not null)`;
    const rows=await sql`insert into neo_private.connect_ai_sessions (connection_id,iv,ciphertext,expires_at)
     select id,${hex(iv)},${hex(cipher)},${expiry} from neo_private.connect_ai_connections
     where id=${d.id} and owner_id=${d.ownerId} and revoked_at is null and expires_at>now()
     on conflict do nothing returning connection_id`;
    result=rows.length===1;
   }else if(p==='/session/read'){
    result=await readSession(d.id,d.ownerId);
   }else if(p==='/connection/read'){
    const row=await getConnection(d.id);
    const gates=await criticalGates();
    const scopes=gates?(productionScopePolicy(gates).normalize(row?.scopes?.join(' '))?.split(' ')??null):
     (await draftsAllowed()?row?.scopes??[READ_SCOPE]:[READ_SCOPE]);
    if(liveConnection(row)&&scopes)result={id:row.id,ownerId:row.owner_id,clientId:row.client_id,expiresAt:Date.parse(row.expires_at),
     environment:profile.name,resource:profile.resource,scopes};
   }else if(p==='/grant/register'){
    const gates=await criticalGates();
    if(gates){
     const connection=await getConnection(d.connectionId);
     const scope=productionScopePolicy(gates).normalize(connection?.scopes?.join(' '));
     if(!liveConnection(connection)||connection.client_id!==d.clientId||!scope||scope!==d.scope)
      return Response.json(false);
    }
    await sql`insert into neo_private.connect_ai_oauth_grants (digest,connection_id,kind,redirect_uri,challenge,expires_at)
     values (${d.digest},${d.connectionId},'code',${d.redirectUri},${d.challenge},${new Date(d.expiresAt)})`;
    result=true;
   }else if(p==='/grant/rotate'){
    const [grant]=await sql`select connection_id from neo_private.connect_ai_oauth_grants where digest=${d.digest} and kind=${d.kind}`;
    const row=grant&&await getConnection(grant.connection_id);
    if(!liveConnection(row)||row.client_id!==d.clientId)return Response.json(null);
    const token=await readSession(row.id,row.owner_id);
    if(!token)return Response.json(null);
    const checked=await verify(token,'inspect',{id:row.id});
    if(checked.ownerId!==row.owner_id||!checked.data||checked.data.revoked_at)return Response.json(null);
    const drafts=await draftsAllowed();
    const gates=await criticalGates();
    const scopes=gates?row.scopes:drafts?row.scopes??[READ_SCOPE]:[READ_SCOPE];
    const scope=gates?productionScopePolicy(gates).normalize(scopes?.join(' ')):connectionScope(scopes,drafts);
    if(gates&&(!Array.isArray(checked.data.scopes)||productionScopePolicy(gates).normalize(checked.data.scopes.join(' '))!==scope))
     return Response.json(null);
    if(!scope)return Response.json(null);
    if(d.requestedScope!=null&&d.requestedScope!==scope)return Response.json({invalidScope:true});
    const [query]=await sql`select neo_private.connect_ai_rotate_grant(
     ${d.digest},${d.kind},${d.clientId},${d.redirectUri},${d.challenge},${d.nextDigest}) as rotated`;
    result=query.rotated?{...query.rotated,scopes}:null;
   }else return new Response(null,{status:404});
   return Response.json(result);
  }
 };
}
