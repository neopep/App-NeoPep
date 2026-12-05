// Compact profile presentation only. Uses the published account APIs unchanged.
import {mountAuthenticator} from './assisted-schedule-admin.mjs';
const svgPaths={
 face:'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3M8 9v2m8-2v2m-4-2v5h-1m-2 2a4.5 4.5 0 0 0 6 0',
 key:'M15 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5Zm-3.5-1.5L3 19v2h3v-3h3v-3l4-4',
 refresh:'M20 8a8 8 0 1 0 0 8m0-13v5h-5'
};
const node=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
const icon=(name)=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS('http://www.w3.org/2000/svg','path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('class','profile-security-symbol');p.setAttribute('d',svgPaths[name]);svg.append(p);return svg;};
const row=(name,title,description)=>{
 const b=node('button','profile-security-row');b.type='button';
 const lead=node('span','profile-security-icon');lead.append(icon(name));
 const words=node('span','profile-security-words'),caption=node('small','',description);
 words.append(node('strong','',title),caption);const arrow=node('span','profile-security-arrow','›');arrow.setAttribute('aria-hidden','true');
 b.append(lead,words,arrow);return {b,caption};
};
const live=(el)=>{el.setAttribute('role','status');el.setAttribute('aria-live','polite');return el;};
const activeGesture=()=>globalThis.navigator?.userActivation?.isActive===true;
const friendly={
 biometric_password_invalid:'Senha não confirmada. Tente novamente.',
 biometric_captcha_invalid:'Renove a verificação de segurança e tente novamente.',
 biometric_rate_limited:'Muitas tentativas. Tente novamente mais tarde.',
 biometric_reauth_unavailable:'Não foi possível confirmar a identidade.',
 biometric_unsupported:'A biometria não está disponível neste aparelho.',
 biometric_challenge_expired:'A confirmação expirou. Toque novamente.',
 NotAllowedError:'Confirmação cancelada ou não concluída. Toque novamente.'
};
export function mountCompactSecurity(root,{current,biometric,authenticator,captchaRequired=false,captcha=globalThis.NeoCaptcha,now=()=>Date.now(),userGesture=activeGesture}){
 let disposed=false;
 const active=()=>!disposed&&root.isConnected&&current();
 const group=node('div','profile-security-options');root.append(group);
 let disposeBio=()=>{},disposeAuth=()=>{};
 if(biometric){
  const region=node('section','profile-security-option');region.setAttribute('data-biometric-pilot','');
  const {b,caption}=row('face','Face ID / Biometria','Consultando…');
  b.disabled=true;const note=live(node('p','profile-security-note'));note.hidden=true;
  const form=node('form','profile-security-proof'),label=node('label','','Confirme a senha da sua conta'),password=node('input');
  password.type='password';password.autocomplete='current-password';password.maxLength=128;password.required=true;label.append(password);form.append(label);
  const captchaRoot=node('div','space');captchaRoot.setAttribute('data-biometric-captcha','');if(captchaRequired)form.append(captchaRoot);
  const submit=node('button','primary full','Confirmar identidade');submit.type='submit';
  const cancel=node('button','text-btn','Cancelar');cancel.type='button';form.append(submit,cancel);form.hidden=true;
  region.append(b,note,form);group.append(region);
  let api,registered=null,recoveryRequired=false,readyUntil=0,busy=false;
  const say=(text)=>{note.textContent=text;note.hidden=!text;};
  const clearProof=()=>{password.value='';if(!form.hidden&&captchaRequired)captcha?.remove?.(captchaRoot);form.hidden=true;};
  const showProof=()=>{if(!active())return;readyUntil=0;form.hidden=false;caption.textContent='Confirme sua identidade';say('Somente no primeiro cadastro, sem sair da conta.');if(captchaRequired)void captcha?.mount?.(captchaRoot);password.focus();};
  const run=async(fn)=>{
   if(busy||!active())return;busy=true;b.disabled=true;submit.disabled=true;cancel.disabled=true;
   try{await fn();}
   catch(error){if(!active())return;readyUntil=0;if(error?.message==='recent_login_required'&&registered===false)showProof();
    else{caption.textContent=registered===true?'Cadastrada · tentar novamente':registered===false?'Cadastrar biometria':'Consultar novamente';say(friendly[error?.message]||friendly[error?.name]||'Não foi possível confirmar a biometria nesta sessão.');if(!form.hidden&&captchaRequired)void captcha?.reset?.(captchaRoot);}}
   finally{busy=false;if(active()){b.disabled=!form.hidden;submit.disabled=false;cancel.disabled=false;}}
  };
  const prepare=async(proof)=>{
   readyUntil=0;const kind=registered?'test':'enroll';await api.prepare(kind,proof);
   if(!active())return;clearProof();readyUntil=now()+145000;
   caption.textContent=registered?'Cadastrada · toque para confirmar':'Toque para cadastrar';
  };
  const load=async()=>{
   if(!api)api=await biometric();if(!active())return;
   readyUntil=0;clearProof();const status=await api.status();if(!active())return;
   if(typeof status?.registered!=='boolean')throw Error('biometric_unavailable');
   registered=status.registered;recoveryRequired=status.recovery_required===true;say('');
   if(registered){caption.textContent='Cadastrada · preparando confirmação…';await prepare();}
   else if(status.recovery_required){caption.textContent='Recuperação necessária';say('A credencial precisa ser recuperada pelo procedimento seguro da conta.');}
   else caption.textContent='Cadastrar biometria';
  };
  const complete=async()=>{
   if(!active()||readyUntil<=now())throw Error('biometric_challenge_expired');
   readyUntil=0;const receipt=await api.complete();if(!active())return;
   if(receipt?.state==='registered'&&registered===false){registered=true;caption.textContent='Cadastrada · toque para testar';say('Biometria cadastrada. Confirme para testar.');return;}
   if(receipt?.state!=='verified_test'||registered!==true)throw Error('biometric_receipt_invalid');
   caption.textContent='Cadastrada · teste confirmado';say('Confirmação validada pelo servidor. Este teste não autoriza campanhas.');
  };
  b.onclick=()=>run(async()=>{
   if(registered===null||recoveryRequired){await load();return;}
   if(readyUntil>now())return complete(); // direct user click: no network await before native WebAuthn
   say('');await prepare();
   if(active()&&readyUntil>now()&&userGesture())await complete();
   else if(active()&&readyUntil>now())say('Toque novamente para confirmar com a segurança do aparelho.');
  });
  form.onsubmit=event=>{event.preventDefault();void run(async()=>{
   const value=password.value;if(!value||value.length>128)throw Error('biometric_password_invalid');
   const token=captchaRequired?captcha?.take?.(captchaRoot):undefined;
   if(captchaRequired&&!token)throw Error('biometric_captcha_invalid');
   password.value='';await prepare({password:value,captchaToken:token});
   if(active()&&readyUntil>now()&&userGesture())await complete();
  });};
  cancel.onclick=()=>{clearProof();readyUntil=0;caption.textContent='Cadastrar biometria';say('Cadastro cancelado. Sua sessão permanece conectada.');b.disabled=false;};
  disposeBio=()=>{readyUntil=0;clearProof();};
  void run(load);
 }
 const authRegion=node('section','profile-security-option');
 const {b:authButton,caption:authCaption}=row('key','Gerenciar autenticador','Opção alternativa');
 const authBody=node('div','profile-security-auth');authBody.hidden=true;
 authButton.setAttribute('aria-expanded','false');authRegion.append(authButton,authBody);group.append(authRegion);
 let authEpoch=0,authApi=null,authCleanup=null;
 const closeAuth=()=>{
  authEpoch++;authCleanup?.();authCleanup=null;authBody.replaceChildren();authBody.hidden=true;
  authButton.setAttribute('aria-expanded','false');authButton.disabled=false;authCaption.textContent='Opção alternativa';
  const previous=authApi;authApi=null;if(previous)void previous.cancel().catch(()=>{});
 };
 authButton.onclick=async()=>{
  if(!active())return;
  if(!authBody.hidden){closeAuth();return;}
  const epoch=++authEpoch;authBody.hidden=false;authButton.setAttribute('aria-expanded','true');authCaption.textContent='Consultando…';
  const valid=()=>active()&&epoch===authEpoch&&!authBody.hidden;
  try{
   const api=await authenticator();if(!valid())return;authApi=api;
   const verified=await api.status();if(!valid())return;
   if(verified===true){authCaption.textContent='Autenticador verificado';return;}
   if(verified!==false)throw Error('authenticator_state_invalid');
   authCaption.textContent='Não cadastrado';
   const guarded={status:()=>api.status(),async begin(){if(!valid())throw Error('browser_account_changed');const v=await api.begin();if(!valid()){await api.cancel();throw Error('browser_account_changed');}return v;},confirm:code=>{if(!valid())throw Error('browser_account_changed');return api.confirm(code);},cancel:()=>api.cancel()};
   authCleanup=mountAuthenticator(authBody,guarded);
   const nested=authBody.querySelector('details');if(nested)nested.open=true;
  }catch{if(valid()){authCaption.textContent='Indisponível · toque para fechar';authBody.textContent='Não foi possível consultar o autenticador nesta sessão.';}}
 };
 disposeAuth=closeAuth;
 return ()=>{disposed=true;disposeBio();disposeAuth();};
}
