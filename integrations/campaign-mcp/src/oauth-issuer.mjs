import {READ_SCOPE, DRAFT_SCOPE, allowedScope, productionScopePolicy} from './scopes.mjs';
import {productionProfile} from './environments.mjs';
import {SignJWT} from 'jose';
import {challengeS256} from './pkce.mjs';
import {neoCimdClientAllowed} from './cimd-client.mjs';

const encode=value=>new TextEncoder().encode(value);
const hex=bytes=>Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
const digest=async value=>hex(await crypto.subtle.digest('SHA-256',encode(value)));
const secret=()=>hex(crypto.getRandomValues(new Uint8Array(32)));

const isSecret=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
const ok=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store','Pragma':'no-cache'}});
const invalid=()=>Error('INVALID_GRANT');

export function createIssuer({issuer,resource,key,keyId,publicJwk,clients,store,confirmNeoPepSession,enableDrafts=false,productionScopeGates}){
 if(new URL(issuer).protocol!=='https:'||new URL(resource).protocol!=='https:'||!key||!keyId||
  !(clients instanceof Map)||!store||typeof confirmNeoPepSession!=='function')throw Error('Invalid issuer configuration');
 const drafts=enableDrafts===true&&new URL(issuer).origin==='https://connect-teste.neopep.com.br';
 const production=issuer===productionProfile.issuerOrigin&&resource===productionProfile.resource;
 const policy=production&&productionScopeGates?productionScopePolicy(productionScopeGates):null;
 const normalize=value=>policy?policy.normalize(value):allowedScope(value,drafts);
 const registered=scopes=>Array.isArray(scopes)?normalize(scopes.join(' ')):null;
 const scopesSupported=policy?.supported??(drafts?[READ_SCOPE,DRAFT_SCOPE]:[READ_SCOPE]);
 const metadata={issuer,authorization_endpoint:issuer+'/oauth/authorize',token_endpoint:issuer+'/oauth/token',
  jwks_uri:issuer+'/.well-known/jwks.json',response_types_supported:['code'],
  grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],
  token_endpoint_auth_methods_supported:['none'],client_id_metadata_document_supported:true,authorization_response_iss_parameter_supported:true,scopes_supported:scopesSupported};
 const jwks=publicJwk?.kty==='EC'&&publicJwk.crv==='P-256'&&
  [publicJwk.x,publicJwk.y].every(value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value))
  ?{keys:[{kty:'EC',crv:'P-256',x:publicJwk.x,y:publicJwk.y,alg:'ES256',use:'sig',kid:keyId}]}:null;
 if(!jwks)delete metadata.jwks_uri;
 const protectedResource={resource,authorization_servers:[issuer],scopes_supported:scopesSupported};
 const allowClient=(clientId,redirectUri)=>neoCimdClientAllowed(clients,clientId,redirectUri);
 return {
  metadata,protectedResource,jwks,normalizeScope:normalize,criticalConsent:policy?.consent,
  consentAction:scope=>{
   if(policy?.consent(scope))return 'approve_critical';
   const scopes=scope.split(' ');
   if(scopes.includes('campaigns:app-drafts'))return scopes.includes('campaigns:media')?'approve_app_media':'approve_app_drafts';
   if(scopes.includes('campaigns:media'))return 'approve_media';
   return scopes.includes(DRAFT_SCOPE)?'approve_drafts':'approve';
  },
  // Call only behind the host's explicit consent and CSRF-protected session flow.
  async issueCode({session,clientId,redirectUri,challenge,method,requestedResource,requestedScope,consent}){
   if(consent!==true||!await allowClient(clientId,redirectUri)||requestedResource!==resource||!normalize(requestedScope)||
     method!=='S256'||typeof challenge!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(challenge))throw invalid();
   const identity=await confirmNeoPepSession(session,{clientId,resource});
   if(!identity?.connectionId||identity.campaignAdmin!==true)throw invalid();
   if(registered(identity.scopes??[READ_SCOPE])!==normalize(requestedScope))throw invalid();
   const code=secret();
   const saved=await store.registerCode({digest:await digest(code),connectionId:identity.connectionId,clientId,
    redirectUri,challenge,scope:normalize(requestedScope),expiresAt:Date.now()+120000});
   if(saved===false)throw invalid();
   return code;
  },
  async exchange(fields){
   const clientId=fields.client_id;
   const codeGrant=fields.grant_type==='authorization_code';
   if(fields.resource!==resource&&(codeGrant||fields.resource!==undefined))throw invalid();
   if(!codeGrant&&fields.grant_type!=='refresh_token')throw invalid();
   const previous=codeGrant?fields.code:fields.refresh_token;
   const redirectUri=codeGrant?fields.redirect_uri:null;
   if(!isSecret(previous)||!await allowClient(clientId,redirectUri))throw invalid();
   let challenge=null;
   if(codeGrant){try{challenge=await challengeS256(fields.code_verifier);}catch{throw invalid();}}
   const requestedScope=fields.scope===undefined?null:normalize(fields.scope);
   if(fields.scope!==undefined&&!requestedScope)throw Error('INVALID_SCOPE');
   const next=secret();
   const grant=await store.rotate({digest:await digest(previous),kind:codeGrant?'code':'refresh',
    clientId,redirectUri,challenge,nextDigest:await digest(next),requestedScope});
   if(grant?.invalidScope)throw Error('INVALID_SCOPE');
   if(!grant?.id||!grant.ownerId)throw invalid();
   const scope=registered(grant.scopes??[READ_SCOPE]);
   if(!scope||(fields.scope!==undefined&&normalize(fields.scope)!==scope))throw invalid();
   const token=await new SignJWT({connection_id:grant.id,client_id:clientId,scope})
    .setProtectedHeader({alg:'ES256',kid:keyId,typ:'at+jwt'}).setIssuer(issuer).setAudience(resource)
    .setSubject(grant.ownerId).setIssuedAt().setExpirationTime('5m').sign(key);
   return {access_token:token,token_type:'Bearer',expires_in:300,refresh_token:next,scope};
  }
 };
}

export function makeDiscoveryHandler(issuer){
 return request=>{
  if(request.method!=='GET')return null;
  const path=new URL(request.url).pathname;
  if(path==='/.well-known/jwks.json'&&issuer.jwks)return ok(issuer.jwks);
  if(path==='/.well-known/oauth-authorization-server')return ok(issuer.metadata);
  if(path==='/.well-known/oauth-protected-resource/mcp'||path==='/.well-known/oauth-protected-resource')
   return ok(issuer.protectedResource);
  return null;
 };
}

export async function handleTokenRequest(issuer,request){
 if(request.method!=='POST')return new Response(null,{status:405,headers:{Allow:'POST','Cache-Control':'no-store'}});
 if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers.get('content-type')||''))
  return ok({error:'invalid_request'},400);
 const reader=request.body?.getReader();
 if(!reader)return ok({error:'invalid_request'},400);
 try{
  let size=0,raw='';
  const decoder=new TextDecoder('utf-8',{fatal:true});
  for(;;){
   const {value,done}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>8192){await reader.cancel();return ok({error:'invalid_request'},400);}
   raw+=decoder.decode(value,{stream:true});
  }
  const values=new URLSearchParams(raw+decoder.decode());
  if(new Set(values.keys()).size!==[...values.keys()].length)return ok({error:'invalid_request'},400);
  return ok(await issuer.exchange(Object.fromEntries(values)));
 }catch(err){
  if(err.message==='INVALID_GRANT')return ok({error:'invalid_grant'},400);
  if(err.message==='INVALID_SCOPE')return ok({error:'invalid_scope'},400);
  if(err instanceof TypeError)return ok({error:'invalid_request'},400);
  return ok({error:'temporarily_unavailable'},503);
 }
}
