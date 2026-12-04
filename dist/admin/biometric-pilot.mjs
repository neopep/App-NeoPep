// Candidate pilot, not an authorization for campaigns.
const RP='app.neopep.com.br',ORIGIN='https://'+RP;
const decode=s=>{if(typeof s!=='string'||! /^[A-Za-z0-9_-]+$/.test(s))throw Error('invalid_base64url');return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));};
const encode=x=>{const a=new Uint8Array(x);let s='';for(let i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');};
function descriptors(rows){return (rows||[]).map(r=>({...r,id:decode(r.id)}));}
export function publicKeyOptions(options,registration){
 if(!options||typeof options!=='object')throw Error('biometric_options_invalid');
 const key={...options,challenge:decode(options.challenge)};
 if(registration){
  if(options.rp?.id!==RP||options.authenticatorSelection?.userVerification!=='required'||options.authenticatorSelection?.authenticatorAttachment!=='platform')throw Error('biometric_options_invalid');
  key.user={...options.user,id:decode(options.user.id)};key.excludeCredentials=descriptors(options.excludeCredentials);
 }else{
  if(options.rpId!==RP||options.userVerification!=='required'||!options.allowCredentials?.length)throw Error('biometric_options_invalid');
  key.allowCredentials=descriptors(options.allowCredentials);
 }
 return key;
}
export function serializeCredential(credential,registration){
 if(!credential||credential.type!=='public-key'||!credential.response)throw Error('biometric_cancelled');
 const r=credential.response;
 const response={clientDataJSON:encode(r.clientDataJSON)};
 if(registration){response.attestationObject=encode(r.attestationObject);if(typeof r.getTransports==='function')response.transports=r.getTransports();}
 else{response.authenticatorData=encode(r.authenticatorData);response.signature=encode(r.signature);response.userHandle=r.userHandle?encode(r.userHandle):null;}
 return {id:credential.id,rawId:encode(credential.rawId),type:'public-key',response,clientExtensionResults:credential.getClientExtensionResults(),authenticatorAttachment:credential.authenticatorAttachment??undefined};
}
export function createBiometricPilot({call,current,platform=globalThis}){
 let busy=false,pending=null;
 const guard=()=>{if(!current()||platform.location?.origin!==ORIGIN||!platform.isSecureContext)throw Error('biometric_session_invalid');};
 async function rpc(action,data={}){guard();const result=await call(action,data);guard();return result;}
 return {
  async status(){return rpc('status');},
  async prepare(kind){
   if(!['enroll','test'].includes(kind)||busy)throw Error('biometric_busy');busy=true;pending=null;
   try{
    guard();
    if(typeof platform.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable!=='function'||!await platform.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())throw Error('biometric_unsupported');
    const begin=await rpc(kind+'_begin');
    if(!/^[a-f0-9-]{36}$/i.test(begin.id))throw Error('biometric_options_invalid');
    pending={id:begin.id,kind,registration:kind==='enroll',publicKey:publicKeyOptions(begin.options,kind==='enroll'),expires:Date.now()+165000};
   }finally{busy=false;}
  },
  async complete(){
   if(busy||!pending||Date.now()>=pending.expires)throw Error('biometric_challenge_expired');
   guard();const p=pending;pending=null;busy=true;
   try{
    // Called directly by the final button click: retain platform user activation.
    const credential=await platform.navigator.credentials[p.registration?'create':'get']({publicKey:p.publicKey});
    guard();
    const result=await rpc(p.kind+'_finish',{id:p.id,response:serializeCredential(credential,p.registration)});
    if(result.state!==(p.registration?'registered':'verified_test'))throw Error('biometric_receipt_invalid');
    return result;
   }finally{busy=false;}
  }
 };
}

export async function mountBiometricPilot(root,api){
 const status=document.createElement('p'),start=document.createElement('button'),confirm=document.createElement('button'),refresh=document.createElement('button');
 status.setAttribute('role','status');for(const b of [start,confirm,refresh]){b.type='button';b.className='secondary full space';}
 start.hidden=confirm.hidden=true;refresh.textContent='Atualizar estado';root.append(status,start,confirm,refresh);
 let busy=false,registered=false;
 const errors={recent_login_required:'Confirme seu login recente na conta antes de cadastrar a biometria. Não use Sair de todos os dispositivos.',biometric_unsupported:'A segurança nativa deste aparelho não está disponível.',biometric_challenge_expired:'A confirmação expirou. Inicie novamente.'};
 const run=async fn=>{if(busy||!root.isConnected)return;busy=true;start.disabled=confirm.disabled=refresh.disabled=true;try{await fn();}catch(e){confirm.hidden=true;status.textContent=errors[e?.message]||'Não foi possível confirmar a biometria. Consulte o estado antes de tentar novamente.';}finally{busy=false;start.disabled=confirm.disabled=refresh.disabled=false;}};
 const load=async()=>{start.hidden=confirm.hidden=true;const result=await api.status();if(!root.isConnected)return;if(typeof result?.registered!=='boolean')throw Error('biometric_unavailable');registered=result.registered;status.textContent=registered?'Biometria cadastrada para homologação. Ainda não autoriza campanhas.':'Cadastre a segurança nativa do aparelho. Este teste não autoriza campanhas.';start.textContent=registered?'Preparar teste biométrico':'Ativar biometria';start.hidden=false;};
 refresh.onclick=()=>run(load);
 start.onclick=()=>run(async()=>{await api.prepare(registered?'test':'enroll');start.hidden=true;confirm.hidden=false;confirm.textContent=registered?'Confirmar com Face ID / biometria':'Cadastrar com Face ID / biometria';status.textContent='Toque para utilizar a segurança do aparelho.';});
 confirm.onclick=()=>run(async()=>{confirm.hidden=true;const receipt=await api.complete();await load();status.textContent=receipt.state==='registered'?'Biometria cadastrada. Faça o teste de confirmação.':'Confirmação biométrica validada pelo servidor. Nenhuma campanha foi autorizada.';});
 await run(load);
}
