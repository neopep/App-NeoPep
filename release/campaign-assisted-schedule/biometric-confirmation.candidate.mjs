// Candidate only. Do not wire to production confirmation until server WebAuthn MFA
// enrollment, verification, UV enforcement and signed AMR are proven in the hosted project.
const RP='app.neopep.com.br', ORIGIN='https://'+RP;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const unwrap=r=>{if(r?.error||!r?.data)throw Error('biometric_server_failed');return r.data;};
export function createBiometricCandidate({client,accountId,current,requireRecent,sameSession,platform=globalThis,enabled=false}){
 let busy=false;
 const mfa=client.auth.mfa, web=mfa.webauthn;
 async function guard(){
  if(!enabled||!current()||platform.location?.origin!==ORIGIN||!platform.isSecureContext||!web||
     typeof platform.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable!=='function')throw Error('biometric_unavailable');
  const {session}=unwrap(await client.auth.getSession());
  if(session?.user?.id!==accountId||!await sameSession(session)||!current())throw Error('biometric_account_changed');
  return session;
 }
 async function list(){
  await guard();const data=unwrap(await mfa.listFactors());await guard();
  return (data.all||[]).filter(f=>f.factor_type==='webauthn'&&f.status==='verified'&&UUID.test(f.id));
 }
 async function exclusive(fn){if(busy)throw Error('biometric_busy');busy=true;try{return await fn();}finally{busy=false;}}
 async function verified(since){
  const s=await guard();
  const {claims}=unwrap(await client.auth.getClaims(s.access_token));
  const now=Math.floor(Date.now()/1000);
  if(!current()||claims?.sub!==accountId||claims.aal!=='aal2'||
    !Array.isArray(claims.amr)||!claims.amr.some(e=>e.method==='mfa/webauthn'&&Number.isInteger(e.timestamp)&&e.timestamp>since&&e.timestamp<=now&&now-e.timestamp<=120))
    throw Error('biometric_signed_confirmation_missing');
 }
 async function ceremony(factorId,type,signal){
  await guard();
  const since=Math.floor(Date.now()/1000);
  const settings={rpId:RP,rpOrigins:[ORIGIN]};
  const options=type==='create'?{create:{authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required'}}}:{request:{userVerification:'required'}};
  const challenge=unwrap(await web.challenge({factorId,webauthn:settings,signal},options));
  if(challenge.factorId!==factorId||!UUID.test(challenge.challengeId)||challenge.webauthn?.type!==type||!challenge.webauthn.credential_response)throw Error('biometric_challenge_invalid');
  await guard();
  if(signal?.aborted)throw Error('biometric_cancelled');
  unwrap(await web.verify({factorId,challengeId:challenge.challengeId,webauthn:{...settings,type,credential_response:challenge.webauthn.credential_response}}));
  await verified(since);
 }
 return {
  async status(){return (await list()).length>0;},
  async enroll({signal}={}){return exclusive(async()=>{
   await guard();
   if(!await requireRecent())throw Error('browser_reauth_required');
   if(!await platform.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())throw Error('biometric_unavailable');
   if((await list()).length)throw Error('biometric_already_registered');
   await guard();
   // Use the primitive, not register(): the pinned SDK's convenience method can
   // attempt to unenroll an existing same-name factor on enrollment failure.
   const factor=unwrap(await mfa.enroll({factorType:'webauthn',friendlyName:'NeoPep dispositivo'}));
   if(!UUID.test(factor.id))throw Error('biometric_enrollment_invalid');
   await ceremony(factor.id,'create',signal);
   if(!(await list()).some(f=>f.id===factor.id))throw Error('biometric_enrollment_unverified');
   // Enrollment is not approval of any pending campaign.
   return true;
  });},
  async confirm(factorId,{signal}={}){return exclusive(async()=>{
   if(!(await list()).some(f=>f.id===factorId))throw Error('biometric_factor_missing');
   if(!await platform.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())throw Error('biometric_unavailable');
   await ceremony(factorId,'request',signal);return true;
  });}
 };
}
