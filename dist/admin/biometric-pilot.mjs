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
  async prepare(kind,proof){
   if(!['enroll','test'].includes(kind)||busy)throw Error('biometric_busy');busy=true;pending=null;
   try{
    guard();
    if(typeof platform.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable!=='function'||!await platform.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())throw Error('biometric_unsupported');
    if(proof!==undefined&&(kind!=='enroll'||typeof proof.password!=='string'||!proof.password.length||proof.password.length>128))throw Error('biometric_password_invalid');
    let begin;
    try{begin=await rpc(kind+'_begin',proof===undefined?{}:{password:proof.password,captchaToken:proof.captchaToken});}
    finally{if(proof!==undefined){proof.password='';proof.captchaToken=undefined;}}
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

export async function mountBiometricPilot(root,api,{captchaRequired=false,captcha=globalThis.NeoCaptcha}={}){
 const status=document.createElement('p'),start=document.createElement('button'),confirm=document.createElement('button'),refresh=document.createElement('button');
 const form=document.createElement('form'),label=document.createElement('label'),password=document.createElement('input'),submit=document.createElement('button'),cancel=document.createElement('button'),captchaRoot=document.createElement('div');
 status.setAttribute('role','status');for(const b of [start,confirm,refresh,cancel]){b.type='button';b.className='secondary full space';}
 form.className='space';form.hidden=true;label.textContent='Confirme a senha da sua conta';password.type='password';password.autocomplete='current-password';password.maxLength=128;password.required=true;label.append(password);
 submit.type='submit';submit.className='primary full space';submit.textContent='Confirmar identidade';cancel.textContent='Cancelar';form.append(label);
 captchaRoot.className='space';if(captchaRequired){captchaRoot.setAttribute('data-biometric-captcha','');form.append(captchaRoot);}form.append(submit,cancel);
 start.hidden=confirm.hidden=true;refresh.textContent='Atualizar estado';root.append(status,start,form,confirm,refresh);
 let busy=false,registered=false;
 const errors={biometric_password_invalid:'Não foi possível confirmar a senha. Confira e tente novamente.',biometric_captcha_invalid:'A verificação de segurança expirou. Faça uma nova verificação.',biometric_rate_limited:'Muitas tentativas. Tente novamente mais tarde.',biometric_reauth_unavailable:'Não foi possível confirmar sua identidade com segurança.',biometric_unsupported:'A segurança nativa deste aparelho não está disponível.',biometric_challenge_expired:'A confirmação expirou. Inicie novamente.'};
 const hideProof=()=>{password.value='';if(!form.hidden&&captchaRequired)captcha?.remove?.(captchaRoot);form.hidden=true;};
 const showProof=()=>{if(!root.isConnected)return;confirm.hidden=true;start.hidden=true;form.hidden=false;status.textContent='Somente no primeiro cadastro: confirme sua senha sem sair do NeoPep. Depois, use o Face ID ou a biometria.';if(captchaRequired)void captcha?.mount?.(captchaRoot);password.focus();};
 const run=async fn=>{if(busy||!root.isConnected)return;busy=true;for(const b of [start,confirm,refresh,submit,cancel])b.disabled=true;
 try{await fn();}
 catch(e){if(!root.isConnected)return;confirm.hidden=true;if(e?.message==='recent_login_required'&&!registered){showProof();}else{status.textContent=errors[e?.message]||'Não foi possível confirmar a biometria. Consulte o estado antes de tentar novamente.';if(!form.hidden&&captchaRequired)void captcha?.reset?.(captchaRoot);}}
 finally{busy=false;for(const b of [start,confirm,refresh,submit,cancel])b.disabled=false;}};
 const load=async()=>{start.hidden=confirm.hidden=true;hideProof();const result=await api.status();if(!root.isConnected)return;if(typeof result?.registered!=='boolean')throw Error('biometric_unavailable');registered=result.registered;status.textContent=registered?'Biometria cadastrada para homologação. Ainda não autoriza campanhas.':'Cadastre a segurança nativa do aparelho. Este teste não autoriza campanhas.';start.textContent=registered?'Preparar teste biométrico':'Ativar biometria';start.hidden=false;};
 const prepare=async proof=>{await api.prepare(registered?'test':'enroll',proof);if(!root.isConnected)return;hideProof();start.hidden=true;confirm.hidden=false;confirm.textContent=registered?'Confirmar com Face ID / biometria':'Cadastrar com Face ID / biometria';status.textContent='Toque para utilizar a segurança do aparelho.';};
 refresh.onclick=()=>run(load);
 start.onclick=()=>run(()=>prepare());
 cancel.onclick=()=>{hideProof();start.hidden=false;status.textContent='Cadastro cancelado. Sua sessão permanece conectada.';};
 form.onsubmit=event=>{event.preventDefault();if(busy||registered||form.hidden)return;void run(async()=>{const value=password.value;if(!value||value.length>128)throw Error('biometric_password_invalid');const captchaToken=captchaRequired?captcha?.take?.(captchaRoot):undefined;if(captchaRequired&&!captchaToken)throw Error('biometric_captcha_invalid');password.value='';await prepare({password:value,captchaToken});});};
 confirm.onclick=()=>run(async()=>{confirm.hidden=true;const receipt=await api.complete();await load();if(root.isConnected)status.textContent=receipt.state==='registered'?'Biometria cadastrada. Faça o teste de confirmação.':'Confirmação biométrica validada pelo servidor. Nenhuma campanha foi autorizada.';});
 await run(load);
}

// Separate purpose; an enrollment/test assertion is never accepted for device linking.
export function createDeviceBiometric({connectionId,call,current,platform=globalThis}){
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
 if(!uuid.test(connectionId))throw Error('invalid_connection');
 let pending=null,busy=false;
 const guard=()=>{if(!current()||platform.location?.origin!==ORIGIN||!platform.isSecureContext)throw Error('biometric_session_invalid');};
 const rpc=async(action,payload)=>{guard();const result=await call(action,{...payload,connection_id:connectionId});guard();return result;};
 return {
  async prepare(){
   if(busy)throw Error('biometric_busy');pending=null;busy=true;
   try{
    guard();
    if(!await platform.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.())throw Error('biometric_unsupported');
    const r=await rpc('device_begin',{});
    if(r?.state==='already_linked')return 'already_linked';
    if(!uuid.test(r?.id)||r.connection_id!==connectionId)throw Error('biometric_options_invalid');
    pending={id:r.id,publicKey:publicKeyOptions(r.options,false),expires:Date.now()+165000};
    return 'armed';
   }finally{busy=false;}
  },
  async complete(){
   if(busy||!pending||pending.expires<=Date.now())throw Error('biometric_challenge_expired');
   guard();const p=pending;pending=null;busy=true;
   try{
    const credential=await platform.navigator.credentials.get({publicKey:p.publicKey});
    guard();
    const result=await rpc('device_finish',{id:p.id,response:serializeCredential(credential,false)});
    if(result?.state!=='linked'||!uuid.test(result.id)||result.connection_id!==connectionId)throw Error('biometric_receipt_invalid');
    return result;
   }finally{busy=false;}
  },
  cancel(){pending=null;}
 };
}

// Exact operation-specific assertion, independent of enrollment and device linking.
export function createAssistedGrantBiometric({connectionId,targetId,call,current,platform=globalThis}){
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
 if(!uuid.test(connectionId)||!uuid.test(targetId))throw Error('invalid_target');
 let pending=null,busy=false,epoch=0;
 const guard=()=>{if(!current()||platform.location?.origin!==ORIGIN||!platform.isSecureContext)throw Error('biometric_session_invalid');};
 const rpc=async(action,payload)=>{guard();const r=await call(action,{...payload,connection_id:connectionId,target_id:targetId});guard();return r;};
 return {
  async prepare(){
   if(busy)throw Error('biometric_busy');pending=null;busy=true;const token=++epoch;
   try{guard();if(!await platform.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.())throw Error('biometric_unsupported');
    const r=await rpc('assisted_grant_begin',{});
    if(token!==epoch||!uuid.test(r?.id)||r.connection_id!==connectionId||r.target_id!==targetId)throw Error('biometric_options_invalid');
    pending={id:r.id,publicKey:publicKeyOptions(r.options,false),expires:Date.now()+145000};return 'armed';
   }finally{busy=false;}
  },
  async complete(){
   if(busy||!pending||pending.expires<=Date.now())throw Error('biometric_challenge_expired');
   guard();const p=pending,token=epoch;pending=null;busy=true;
   try{const credential=await platform.navigator.credentials.get({publicKey:p.publicKey});guard();
    if(token!==epoch)throw Error('biometric_session_invalid');
    const r=await rpc('assisted_grant_finish',{id:p.id,response:serializeCredential(credential,false)});
    if(token!==epoch||r?.state!=='verified'||r.purpose!=='assisted_grant'||r.proof_id!==p.id||r.target_id!==targetId||r.connection_id!==connectionId)throw Error('biometric_receipt_invalid');
    return r;
   }finally{busy=false;}
  },
  cancel(){epoch++;pending=null;}
 };
}

export function createNativeConfirmationBiometric({connectionId,targetId,call,current,platform=globalThis}){
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
 if(!uuid.test(connectionId)||!uuid.test(targetId))throw Error('invalid_target');
 let pending=null,busy=false,epoch=0;
 const guard=()=>{if(!current()||platform.location?.origin!==ORIGIN||!platform.isSecureContext)throw Error('biometric_session_invalid');};
 const rpc=async(action,payload)=>{guard();const r=await call(action,{...payload,connection_id:connectionId,target_id:targetId});guard();return r;};
 return {
  async prepare(){
   if(busy)throw Error('biometric_busy');pending=null;busy=true;const token=++epoch;
   try{guard();if(!await platform.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.())throw Error('biometric_unsupported');
    const r=await rpc('native_confirm_begin',{});
    if(token!==epoch||!uuid.test(r?.id)||r.connection_id!==connectionId||r.target_id!==targetId)throw Error('biometric_options_invalid');
    pending={id:r.id,publicKey:publicKeyOptions(r.options,false),expires:Date.now()+145000};return 'armed';
   }finally{busy=false;}
  },
  async complete(){
   if(busy||!pending||pending.expires<=Date.now())throw Error('biometric_challenge_expired');
   guard();const p=pending,token=epoch;pending=null;busy=true;
   try{const credential=await platform.navigator.credentials.get({publicKey:p.publicKey});guard();
    if(token!==epoch)throw Error('biometric_session_invalid');
    const r=await rpc('native_confirm_finish',{id:p.id,response:serializeCredential(credential,false)});
    if(token!==epoch||r?.state!=='verified'||r.purpose!=='native_confirmation'||r.proof_id!==p.id||r.target_id!==targetId||r.connection_id!==connectionId)throw Error('biometric_receipt_invalid');
    return r;
   }finally{busy=false;}
  },
  cancel(){epoch++;pending=null;}
 };
}

// Operation proof, separate from enrollment, device linkage and assisted scheduling.
export function createStage04Biometric({connectionId,purpose,call,current,platform=globalThis}){
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
 if(!uuid.test(connectionId)||!['management_confirmation','autonomous_grant','oauth_connection_reuse','management_batch_confirmation'].includes(purpose))throw Error('invalid_target');
 let pending,epoch=0,controller;
 const guard=token=>{
  if(token!==epoch||!current()||platform.location?.origin!==ORIGIN||!platform.isSecureContext)
   throw Error('biometric_session_invalid');
 };
 const rpc=async(token,action,data)=>{
  guard(token);
  const result=await call(action,{...data,purpose,connection_id:connectionId});
  guard(token);return result;
 };
 return {
  async ready(targetId){
   if((targetId==null&&purpose!=='autonomous_grant')||(targetId!=null&&!uuid.test(targetId)))throw Error('invalid_target');
   return (await rpc(epoch,'stage04_ready',targetId?{target_id:targetId}:{}))?.state==='ready';
  },
  async prepare(targetId){
   if(!uuid.test(targetId))throw Error('invalid_target');
   const token=++epoch;pending=null;
   const result=await rpc(token,'stage04_begin',{target_id:targetId});
   if(!uuid.test(result?.id)||result.target_id!==targetId||result.connection_id!==connectionId||result.purpose!==purpose)
    throw Error('biometric_options_invalid');
   pending={id:result.id,targetId,options:publicKeyOptions(result.options,false),expires:Date.now()+145000};
  },
  async complete(){
   const token=epoch,challenge=pending;pending=null;
   guard(token);
   if(!challenge||challenge.expires<=Date.now())throw Error('biometric_challenge_expired');
   const abort=new AbortController();controller=abort;
   try{
    const credential=await platform.navigator.credentials.get({publicKey:challenge.options,signal:abort.signal});
    const result=await rpc(token,'stage04_finish',{id:challenge.id,target_id:challenge.targetId,response:serializeCredential(credential,false)});
    if(result?.state!=='verified'||!uuid.test(result.proof_id)||result.target_id!==challenge.targetId||
       result.connection_id!==connectionId||result.purpose!==purpose)throw Error('biometric_receipt_invalid');
    return result.proof_id;
   }finally{if(controller===abort)controller=null;}
  },
  cancel(){epoch++;pending=null;controller?.abort();}
 };
}
