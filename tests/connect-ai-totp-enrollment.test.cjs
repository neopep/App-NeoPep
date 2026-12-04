const {test}=require('node:test');
const assert=require('node:assert/strict');
test('uses SDK enrollment, requires initial verification and fences account changes',async()=>{
 const {assistedBrowserCallbacks}=await import('../dist/admin/assisted-schedule-admin.mjs');
 let current=true,verified=false,verifications=0;
 const mfa={
  listFactors:async()=>({data:{totp:verified?[{id:'fixture',status:'verified'}]:[]}}),
  enroll:async options=>{assert.equal(options.factorType,'totp');return {data:{id:'fixture',totp:{qr_code:'data:image/svg+xml;utf-8,<svg/>'}}};},
  challengeAndVerify:async ({factorId,code})=>{
   assert.equal(factorId,'fixture');verifications++;
   if(code!=='123456')return {error:{code:'mfa_verification_failed'}};
   verified=true;return {};
  }
 };
 const api=assistedBrowserCallbacks({client:{auth:{mfa,getSession:async()=>({data:{session:{user:{id:'owner'}}}})}},
  enabled:true,requireRecent:async()=>true,accountId:'owner',current:()=>current,askCode:()=> '123456'});
 await assert.rejects(api.challengeTotp(),/browser_totp_missing/);
 assert.match((await api.authenticator.begin()).qr,/^data:image\/svg\+xml;charset=utf-8,/);
 await assert.rejects(api.authenticator.begin(),/totp_setup_pending/);
 await assert.rejects(api.authenticator.confirm('000000'),/browser_totp_invalid/);
 assert.equal(await api.authenticator.status(),false);
 await api.authenticator.confirm('123456');
 assert.equal(await api.authenticator.status(),true);
 await assert.rejects(api.authenticator.begin(),/totp_already_registered/);
 current=false;
 await assert.rejects(api.challengeTotp(),/browser_account_changed/);
 assert.equal(verifications,2);
});

test('initial enrollment refuses stale sign-in before calling SDK mutation',async()=>{
 const {assistedBrowserCallbacks}=await import('../dist/admin/assisted-schedule-admin.mjs');
 let called=0;
 const api=assistedBrowserCallbacks({accountId:'owner',current:()=>true,requireRecent:async()=>false,
  client:{auth:{getSession:async()=>({data:{session:{user:{id:'owner'}}}}),mfa:{
   listFactors:async()=>({data:{totp:[]}}),enroll:async()=>{called++;}
  }}}});
 await assert.rejects(api.authenticator.begin(),/browser_reauth_required/);
 assert.equal(called,0);
});
