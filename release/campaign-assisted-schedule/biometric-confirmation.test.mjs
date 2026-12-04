import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createBiometricCandidate} from './biometric-confirmation.candidate.mjs';
const id='a5100000-2026-4000-8000-000000000001';
function fixture({enabled=true,origin='https://app.neopep.com.br',recent=true,session=true,method='mfa/webauthn',kind='request'}={}){
 const calls=[];let stamp=0;
 const client={auth:{getSession:async()=>({data:{session:{user:{id:'owner'},access_token:'fixture'}}}),getClaims:async()=>({data:{claims:{sub:'owner',aal:'aal2',amr:[{method,timestamp:stamp}]}}}),mfa:{
 listFactors:async()=>({data:{all:[{id,status:'verified',factor_type:'webauthn'}]}}),
 webauthn:{challenge:async(p,o)=>{calls.push(o);return {data:{factorId:id,challengeId:id,webauthn:{type:kind,credential_response:{fixture:true}}}};},verify:async()=>{calls.push('verify');stamp=Math.floor(Date.now()/1000)-300;return {data:{}};}}
 }}};
 const api=createBiometricCandidate({client,accountId:'owner',current:()=>true,requireRecent:async()=>recent,sameSession:async()=>session,enabled,platform:{location:{origin},isSecureContext:true,PublicKeyCredential:{isUserVerifyingPlatformAuthenticatorAvailable:async()=>true}}});
 return {api,calls};
}
test('disabled and wrong origin fail closed',async()=>{for(const opts of [{enabled:false},{origin:'https://wrong.example'},{session:false}])await assert.rejects(fixture(opts).api.status());});
test('request requires UV and refuses stale signed confirmation',async()=>{const {api,calls}=fixture();await assert.rejects(api.confirm(id),/signed_confirmation_missing/);assert.equal(calls[0].request.userVerification,'required');assert.equal(calls[1],'verify');});
test('creation is not interchangeable with confirmation',async()=>{const {api,calls}=fixture({kind:'create'});await assert.rejects(api.confirm(id),/challenge_invalid/);assert.equal(calls.length,1);});
test('unknown factor cannot initiate a challenge',async()=>{const {api,calls}=fixture();await assert.rejects(api.confirm('wrong'),/factor_missing/);assert.equal(calls.length,0);});
