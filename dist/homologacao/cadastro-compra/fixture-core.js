/* Simulação local, sem autenticação real, dados pessoais, rede ou pagamento. */
'use strict';
(function(root){
 const initial=()=>Object.freeze({step:'signup',authenticated:false,paid:false,onboarded:false});
 function transition(state,event){
  if(event==='reset')return initial();
  const next=(step,extra={})=>Object.freeze({...state,...extra,step});
  switch(state.step){
   case 'signup':if(event==='confirm_fixture_account')return next('product',{authenticated:true});break;
   case 'product':if(state.authenticated&&event==='add')return next('cart');break;
   case 'cart':if(state.authenticated&&event==='continue')return next('address');if(event==='back')return next('product');break;
   case 'address':if(state.authenticated&&event==='continue')return next('payment');if(event==='back')return next('cart');break;
   case 'payment':if(state.authenticated&&event==='simulate_payment')return next('pending');if(event==='back')return next('address');break;
   case 'pending':if(state.authenticated&&event==='fixture_paid')return next('invite',{paid:true});if(event==='fixture_failed')return next('orders',{paid:false});break;
   case 'invite':if(state.authenticated&&state.paid&&event==='start_profile')return next('onboarding');if(event==='later')return next('orders');break;
   case 'orders':if(state.authenticated&&event==='start_profile')return next('onboarding');break;
   case 'onboarding':if(state.authenticated&&event==='complete_fixture_profile')return next('done',{onboarded:true});if(event==='later')return next('orders');break;
  }
  return state;
 }
 const api=Object.freeze({initial,transition});
 if(typeof module==='object'&&module.exports)module.exports=api;else root.NeoRegistrationFixture=api;
})(typeof window==='undefined'?null:window);
