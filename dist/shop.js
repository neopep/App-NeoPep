window.NeoShop=(()=>{
 // Release interlock: new financial functions remain isolated in Teste until separately homologated.
 const newFinancialFeatures=false;
 const preparatoryInstallmentConfig=true;
 const internalPurchaseNotices=true;
 const C=window.NeoShopCore,e=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const bag='<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M10 15h28l3 28H7l3-28Z"/><path d="M17 17V12a7 7 0 0 1 14 0v5"/></svg>';
 const statusNames={awaiting_payment:'Aguardando pagamento',pending:'Pagamento em análise',paid:'Pagamento aprovado',test_paid:'Teste aprovado · sem cobrança real',paid_review:'Pagamento em conferência pela loja',expired:'Pedido expirado',rejected:'Pagamento não aprovado',cancelled:'Pagamento cancelado',refunded:'Pagamento reembolsado',charged_back:'Pagamento contestado'};
 let context={},owner='',generation=0,data=null,busy=false,error='',mode='catalog',selected=null,search='',category='',sort='recent',cart=[],quote=null,orders=[],orderID=null,requestKey='',address={},savedAddresses=[],addressError='',addressEditing=false,product={},productImages=[],photoIndex=0,mediaBusy=false,mediaVersion=0,lastLoad=0,searchTimer,cepTimer,cepRequest=0,paymentReturned=false,paymentReturnOrder='',orderFilter='all',orderSearch='',orderEnvironment='production',stopOrderScanner=null;
 let homeProducts=[],homeLast=0,homeBusy=false,homeIndex=0,homePaused=false,homeRequest=0,pendingProduct=null;const photoCache=new Map();
 let visibilityUnsubscribe,visibilityEpoch=0,visibilityTimer=0,visibilityPoll=0;
 const visibilityPanels=new WeakMap(),duplicateRequests=new Map();
 let visibilityDirty=false;
 let lastShopRenderKey='',quietLoad=null;
 const visibilityNames={public:'Visível para todos',blocklist:'Bloquear membros específicos',allowlist:'Ocultar para todos, exceto'};
 async function withShopReadDeadline(task,ms=8000){
  let timer;
  try{return await Promise.race([task(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('A consulta da loja demorou mais que o esperado. Tente novamente.')),ms);})]);}
  finally{clearTimeout(timer);}
 }
 const timedShopReads=new Set(['catalog','product_detail','quote','orders','manage_orders']);
 const rpc=(action,payload={})=>timedShopReads.has(action)?withShopReadDeadline(()=>window.NeoCloud.shop(action,payload)):window.NeoCloud.shop(action,payload);
 function clearPhoto(){mediaVersion++;mediaBusy=false;for(const image of productImages)if(image.local)URL.revokeObjectURL(image.url);productImages=[]}
 const photoPaths=p=>[...new Set((p.photo_paths?.length?p.photo_paths:p.photo_path?[p.photo_path]:[]).filter(x=>typeof x==='string'&&x))];
 async function hydratePhotos(p,all=false){const paths=photoPaths(p),token=generation;const photos=await Promise.all(paths.slice(0,all?6:1).map(async path=>{const cached=photoCache.get(path);if(cached&&cached.expires>Date.now())return {path,url:cached.url};try{const url=await withShopReadDeadline(()=>window.NeoCloud.shopPhotoURL(path));if(token===generation)photoCache.set(path,{url,expires:Date.now()+120000});return {path,url}}catch{return {path,url:''}}}));if(token!==generation)return;p.photos=photos;p.photo_url=photos[0]?.url||'';}
 const trash='<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 10v7m4-7v7"/></svg>';
 function session(user){window.NeoShopPromotions?.session(user);const key=user?.id||'';if(key===owner)return;visibilityUnsubscribe?.();visibilityUnsubscribe=null;clearTimeout(visibilityTimer);if(visibilityPoll)clearInterval(visibilityPoll);visibilityPoll=0;visibilityTimer=0;owner=key;generation++;lastShopRenderKey='';quietLoad=null;clearTimeout(demandTimer);demandView=null;demandAttempts.clear();installmentPreferences.clear();cartInstallmentPreference=null;document.querySelector('.shop-payment-settings-dialog')?.close();feeSnapshot=null;feeSyncMessage='';generalInstallments=null;paymentReturned=false;paymentReturnOrder='';shopNoticeSettings=null;shopNoticeList=[];shopNoticeBusy=false;productInstallmentPolicies.clear();cartInstallmentPolicy=null;installmentRequest++;installmentState=null;installmentReadFailed=false;installmentAdmin=null;installmentAdminBusy=false;data=null;homeProducts=[];homeLast=0;homeBusy=false;homeIndex=0;pendingProduct=null;homeRequest++;busy=false;error='';mode='catalog';selected=null;search='';category='';cart=[];quote=null;orders=[];orderFilter='all';orderSearch='';orderEnvironment='production';stopOrderScanner?.();document.querySelector('[data-shop-label-dialog]')?.remove();document.querySelector('[data-shop-queue-dialog]')?.remove();orderID=null;requestKey='';address={};savedAddresses=[];addressError='';addressEditing=false;product={};clearPhoto();photoCache.clear();duplicateRequests.clear();costRetries.clear();lastLoad=0;
  if(owner&&window.NeoCloud.watchShopVisibility){
   const token=generation;
   let revision=null,reading=false;
   const poll=async()=>{
    if(reading||document.visibilityState==='hidden'||!document.querySelector('[data-shop-root],[data-shop-home]'))return;
    reading=true;
    try{
     const next=await window.NeoCloud.shopVisibilityRevision();
     if(token===generation&&next!==revision){revision=next;refreshVisibility(true);}
    }catch{}finally{reading=false;}
   };
   const fallback=()=>{
    if(!visibilityPoll&&window.NeoCloud.shopVisibilityRevision)visibilityPoll=setInterval(poll,15000);
   };
   try{visibilityUnsubscribe=window.NeoCloud.watchShopVisibility(()=>refreshVisibility(true),status=>{
    if(token!==generation)return;
    if(status==='SUBSCRIBED'){
     if(visibilityPoll)clearInterval(visibilityPoll);visibilityPoll=0;
     if(data||homeLast)refreshVisibility(false);
    }else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status))fallback();
   });}catch{fallback();}
  }
 }
 function refreshVisibility(changed){
  if(!owner||mode==='product'||mode==='bulk')return;
  if(!changed&&data&&!['catalog','detail'].includes(mode))return;
  if(context.admin&&!['catalog','detail'].includes(mode)){
   lastLoad=homeLast=0;
   if(document.querySelector('[data-shop-home]'))void loadHome(context);
   if(document.querySelector('[data-shop-root]')&&!busy)void load(true,!changed);
   return;
  }
  if(changed){
   visibilityEpoch++;homeRequest++;homeBusy=false;homeProducts=[];
   if(data){
    data={...data,products:[]};cart=[];quote=null;draw();
   }
   paintHome();
  }
  homeLast=lastLoad=0;
  if(document.querySelector('[data-shop-home]'))void loadHome(context);
  if(!document.querySelector('[data-shop-root]'))return;
  if(!busy){void load(true,!changed);return;}
  clearTimeout(visibilityTimer);
  visibilityTimer=setTimeout(()=>refreshVisibility(false),150);
 }
 let lastForegroundRefresh=0;
 function refreshOnForeground(){
  const inShop=!!document.querySelector('[data-shop-root]');
  if(busy||document.visibilityState==='hidden'||(inShop?!['catalog','detail'].includes(mode):!document.querySelector('[data-shop-home]'))||
   Date.now()-lastForegroundRefresh<1000)return;
  lastForegroundRefresh=Date.now();
  refreshVisibility(false);
 }
 window.addEventListener?.('focus',refreshOnForeground);
 window.addEventListener?.('pageshow',event=>{if(event.persisted)refreshOnForeground();});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshOnForeground();});

 function refreshOfferCatalog(){
  lastLoad=0;homeLast=0;
  if(document.querySelector('[data-shop-home]'))void loadHome(context);
  if(document.querySelector('[data-shop-root]')&&!busy)void load(true);
 }
 // Refresh offers quietly while browsing; preserve the existing DOM when the visible data is unchanged.
 setInterval(()=>{if(!owner||busy||document.visibilityState!=='visible'||!['catalog','detail'].includes(mode)||!document.querySelector('[data-shop-root]')||document.querySelector('dialog[open],.shop-installment-popover[open],.shop-installment-details[open]')||document.activeElement?.matches?.('input,textarea,select,dialog *'))return;void load(true,true);},60000);
 function shopRenderKey(){
  if(!data||!['catalog','detail'].includes(mode))return '';
  const products=data.products.map(p=>({id:p.id,name:p.name,description:p.description,category:p.category,price:p.price_cents,stock:p.stock,active:p.active,hidden:p.shop_store_hidden,paths:photoPaths(p),offer:activeOffer(p)}));
  const settings=data.settings||{},q=quote;
  return JSON.stringify({owner,mode,selected,photoIndex,search,category,sort,error,busy:busy&&!quietLoad,products,cart,can_manage:data.can_manage,payments_ready:settings.payments_ready,payment_environment:settings.payment_environment,shipping_ready:settings.shipping_ready,shipping_cents:settings.shipping_cents,quote:q?{subtotal_cents:q.subtotal_cents,total_cents:q.total_cents,shipping_cents:q.shipping_cents,discount_cents:q.discount_cents,discounts:q.discounts}:null});
 }
 function draw(quiet=false){const root=document.querySelector('[data-shop-root]');if(!root)return;const key=shopRenderKey();if(quiet&&key&&key===lastShopRenderKey){paintInstallmentSlots();return;}root.outerHTML=view(context);}
 const shopButton=(action,label,extra='',cls='secondary',disabled=false)=>`<button class="${cls}" data-shop="${action}" ${extra} ${disabled?'disabled':''}>${label}</button>`;
 const button=(action,label,extra,cls)=>shopButton(action,label,extra,cls,busy&&!quietLoad);
 const field=(name,label,type='text',value='',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${e(value)}" ${extra}></label>`;
 const digits=(value,max=99)=>String(value||'').replace(/\D/g,'').slice(0,max);
 const formatCEP=value=>digits(value,8).replace(/(\d{5})(\d)/,'$1-$2');
 const formatCPF=value=>digits(value,11).replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d{1,2})$/,'$1-$2');
 const formatCNPJ=value=>digits(value,14).replace(/(\d{2})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1/$2').replace(/(\d{4})(\d{1,2})$/,'$1-$2');
 const formatPhone=value=>{const d=digits(value,11);return d.length>10?d.replace(/(\d{2})(\d{5})(\d{0,4})/,'($1) $2-$3'):d.replace(/(\d{2})(\d{4})(\d{0,4})/,'($1) $2-$3')};
 const countries=[['55','🇧🇷 Brasil +55'],['1','🇺🇸 EUA/Canadá +1'],['54','🇦🇷 Argentina +54'],['56','🇨🇱 Chile +56'],['57','🇨🇴 Colômbia +57'],['51','🇵🇪 Peru +51'],['598','🇺🇾 Uruguai +598'],['595','🇵🇾 Paraguai +595'],['591','🇧🇴 Bolívia +591'],['593','🇪🇨 Equador +593'],['58','🇻🇪 Venezuela +58'],['351','🇵🇹 Portugal +351'],['34','🇪🇸 Espanha +34'],['33','🇫🇷 França +33'],['39','🇮🇹 Itália +39'],['44','🇬🇧 Reino Unido +44'],['49','🇩🇪 Alemanha +49'],['41','🇨🇭 Suíça +41'],['353','🇮🇪 Irlanda +353'],['31','🇳🇱 Países Baixos +31'],['32','🇧🇪 Bélgica +32'],['81','🇯🇵 Japão +81'],['86','🇨🇳 China +86'],['61','🇦🇺 Austrália +61'],['64','🇳🇿 Nova Zelândia +64']];
 function phoneField(){return `<label>Celular com DDD<div class="shop-phone-field"><select name="phone_country" aria-label="País do telefone">${countries.map(([code,label])=>`<option value="${code}" ${(address.phone_country||'55')===code?'selected':''}>${label}</option>`).join('')}</select><input name="phone" type="tel" value="${e(formatPhone(address.phone||''))}" required maxlength="16" inputmode="tel" autocomplete="tel-national" placeholder="(11) 99999-9999"></div></label>`}
 const mp=()=>`<div class="shop-mp"><img src="assets/brands/mercadopago.svg" width="38" height="38" alt="Mercado Pago"><div><strong>Mercado Pago</strong><small>${data?.settings.payments_ready?'Pagamento no ambiente do provedor':'Integração de pagamento em preparação'}</small></div></div>`;
 function lines(){return cart.map(row=>({row,p:data?.products.find(p=>p.id===row.product_id)})).filter(x=>x.p)}
 const subtotal=()=>lines().reduce((sum,{row,p})=>sum+p.price_cents*row.quantity,0);
 const cartCount=()=>cart.reduce((n,r)=>n+r.quantity,0);
 const empty=(title,text)=>`<div class="empty">${bag}<strong>${e(title)}</strong><p>${e(text)}</p></div>`;
 function cartLines(compact=false){return lines().map(({row,p})=>`<div class="shop-cart-row"><div><strong>${e(p.name)}</strong><small>${C.money(p.price_cents)} · ${row.quantity} un.</small>${!compact?button('remove','Remover',`data-id="${e(p.id)}"`,'text-btn'):''}</div><div class="shop-quantity">${!compact?button('minus','−',`data-id="${e(p.id)}" aria-label="Diminuir quantidade de ${e(p.name)}"`):''}<b>${C.money(p.price_cents*row.quantity)}</b>${!compact?button('add','+',`data-id="${e(p.id)}" aria-label="Aumentar quantidade de ${e(p.name)}"`):''}</div></div>`).join('')}
 const unitDiscountLabel=discount=>Number.isSafeInteger(discount?.unit_discount_cents)&&discount.unit_discount_cents>0?' · '+C.money(discount.unit_discount_cents)+' por unidade':'';
 function discountDetails(q){return (q?.discounts||[]).map(d=>`<div class="shop-total shop-saving"><span>${e(d.name)}${d.code?' · '+e(d.code):''}${unitDiscountLabel(d)}</span><b>− ${C.money(d.amount_cents)}</b></div>`).join('');}
 // Temporary checkout UI gate: keep method-specific support for future reactivation.
 const showCheckoutPaymentMethods=false;
 function checkoutPaymentMethod(value){return showCheckoutPaymentMethods?(value||'any'):'any';}
 function discountOptions(){if(!data?.promotions_ready)return '';return `<div class="shop-discount-options space"><h3>Descontos e cupom</h3><form data-shop-form="discount_options"><label>${showCheckoutPaymentMethods?'Forma de pagamento para calcular descontos':'Pagamento'}<select name="payment_method">${[['any','Escolher no Mercado Pago'],['pix','Pix'],['credit_card','Cartão de crédito'],['boleto','Boleto']].filter(([v])=>showCheckoutPaymentMethods||v==='any').map(([v,t])=>`<option value="${v}" ${checkoutPaymentMethod(quote?.payment_method||data.payment_method)===v?'selected':''}>${t}</option>`).join('')}</select></label><label>Cupom (opcional)<input name="coupon_code" value="${e(quote?.coupon_code??data.coupon_code??'')}" maxlength="32" autocapitalize="characters" autocomplete="off" placeholder="Digite seu cupom"></label><div class="shop-admin-actions space"><button class="secondary" ${busy?'disabled':''}>Aplicar</button>${quote?.coupon_code?button('clear_coupon','Remover cupom','type="button"','text-btn'):''}</div><p class="sub">${showCheckoutPaymentMethods?'O desconto acompanha a forma escolhida. A cobrança será feita no Mercado Pago.':'Escolha a forma de pagamento no ambiente seguro do Mercado Pago.'}</p></form><p role="status">${e(quote?.coupon_message||'Promoções válidas são aplicadas automaticamente.')}</p></div>`;}
 function totals(){const settings=data.settings,shipping=quote?.shipping_cents??settings.shipping_cents,calculated=!!address?.state&&!!quote,shippingLabel=!settings.shipping_ready?'A configurar pela loja':!calculated?'A calcular':shipping===0?'Grátis':C.money(shipping),totalLabel=!settings.shipping_ready?'Disponível após configurar entrega':!calculated?'A calcular':C.money(quote.total_cents);return `<div class="shop-total"><span>Produtos</span><b>${C.money(quote?.subtotal_cents??subtotal())}</b></div>${discountDetails(quote)}${quote?.discount_cents>0?`<div class="shop-total shop-saving"><strong>Você economiza</strong><strong>${C.money(quote.discount_cents)}</strong></div>`:''}<div class="shop-total"><span>Entrega</span><b>${shippingLabel}</b></div><div class="shop-total shop-grand"><span>Total</span><b>${totalLabel}</b></div>${calculated?cartPaymentHint(quote.total_cents):''}` }
 function summary(editable=false){return `<aside class="card shop-summary"><h2>Seu carrinho <span class="tag">${cartCount()}</span></h2>${cartLines(!editable)}${totals()}${mp()}</aside>`}
 function activeOffer(p){
  const offer=p?.offer,base=Number(p?.price_cents),sale=Number(offer?.price_cents);
  if(!p||p.active===false||p.shop_store_hidden===true||p.stock<=0||!offer||!Number.isSafeInteger(base)||!Number.isSafeInteger(sale)||sale<1||sale>=base||Number(offer.original_price_cents)!==base||offer.valid_until&&Date.parse(offer.valid_until)<=Date.now())return null;
  const percent=Math.floor((base-sale)*10000/base)/100;
  return {base,sale,unitLabel:unitDiscountLabel(offer),percent:percent.toLocaleString('pt-BR',{maximumFractionDigits:2})};
 }
 const displayPrice=p=>activeOffer(p)?.sale??p.price_cents;
 // Provider quotes are authoritative only at the exact amount. No estimates or inferred rates are shown.
 function installmentRows(amount,quotes,now=Date.now()){
  if(!Number.isSafeInteger(amount)||amount<1)return {rows:[],estimated:false};
  const fresh=(Array.isArray(quotes)?quotes:[]).filter(q=>Date.parse(q.expires_at)>now&&Array.isArray(q.rows));
  const valid=r=>['visa','master'].includes(r.method)&&Number.isInteger(r.installments)&&r.installments>=1&&r.installments<=24&&Number.isFinite(r.buyer_rate)&&r.buyer_rate>=0&&r.buyer_rate<=1000&&Number.isSafeInteger(r.installment_cents)&&r.installment_cents>0&&Number.isSafeInteger(r.total_cents)&&r.total_cents>0;
  const exact=fresh.find(q=>q.amount_cents===amount);
  if(exact)return {rows:exact.rows.filter(valid),estimated:false};
  return {rows:[],estimated:false};
 }
 let installmentState=null,installmentRequest=0,installmentAdmin=null,installmentAdminBusy=false,installmentAdminMessage='';
 let installmentReadFailed=false;
 let demandTimer=null,demandActive=null,demandView=null;
 const demandAttempts=new Map();
 const installmentPreferences=new Map();
 let cartInstallmentPreference=null;
 function paintInstallmentSlots(){
  for(const slot of document.querySelectorAll('[data-installment-amount]')){
   const html=installmentContent(Number(slot.dataset.installmentAmount),slot.dataset.expanded==='true',slot.dataset.installmentScope);
   const open=slot.querySelector('details[open]');
   const normalized=slot.innerHTML.replace(/<details([^>]*?) open(?:="")?/g,'<details$1');
   if(slot.innerHTML===html||normalized===html)continue;
   slot.innerHTML=html;
   if(open)slot.querySelector('details')?.setAttribute('open','');
  }
 }
 async function withInstallmentDeadline(task,ms){
  let timer;
  try{
   return await Promise.race([task(),new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error('installment_timeout')),ms);
   })]);
  }finally{clearTimeout(timer);}
 }
 function queueInstallmentDemand({amount,product,state}){
  if(!owner||installmentState?.enabled!==true||typeof window.NeoCloud?.shopInstallmentDemand!=='function'||
     !Number.isSafeInteger(amount)||amount<1||installmentRows(amount,installmentState.quotes).rows.length)return;
  const token=generation,environment=installmentState.environment,key=[token,environment,amount].join(':');
  for(const [entry,until] of demandAttempts)if(until<=Date.now())demandAttempts.delete(entry);
  if(demandView?.key===key||demandActive?.key===key)return true;
  if(demandAttempts.has(key))return false;
  if(demandView&&!demandView.product&&product)return;
  clearTimeout(demandTimer);
  demandView={key,amount,product,state,token,environment};
  scheduleInstallmentDemand();
  return true;
 }
 function scheduleInstallmentDemand(){
  clearTimeout(demandTimer);
  if(demandActive||!demandView)return;
  demandTimer=setTimeout(async()=>{
   const target=demandView;if(!target||demandActive)return;
   const {key,amount,product,state,token,environment}=target;
   if(token!==generation||installmentState?.environment!==environment){demandView=null;return;}
   if(installmentRows(amount,installmentState.quotes).rows.length){demandView=null;paintInstallmentSlots();return;}
   demandActive=target;paintInstallmentSlots();
   try{
    const result=await withInstallmentDeadline(()=>window.NeoCloud.shopInstallmentDemand({
     amount_cents:amount,product_id:product||null,state:state||null
    }),32000);
    if(token!==generation||installmentState?.environment!==environment)return;
    if(['success','partial','cached'].includes(result?.status))await readInstallments(undefined,false);
   }catch{}finally{
    demandActive=null;
    if(token===generation){
     demandAttempts.set(key,Date.now()+300000);
     if(demandView?.key===key)demandView=null;
     paintInstallmentSlots();
    }
    // A newer total may have arrived while the provider was busy.
    // Do not drop it, or allow an old session to paint another account.
    scheduleInstallmentDemand();
   }
  },300);
 }
 async function readInstallments(products=data?.products||[],demand=true){
  if(typeof window.NeoCloud?.shopInstallmentQuotes!=='function')return;
  const token=generation,request=++installmentRequest;
  const visible=products.filter(p=>p.active!==false&&p.shop_store_hidden!==true&&p.stock>0)
   .sort((a,b)=>Number(b.id===selected)-Number(a.id===selected)).slice(0,99);
  const amounts=[...new Set([...visible.map(displayPrice),...(Number.isSafeInteger(quote?.total_cents)?[quote.total_cents]:[])])].filter(n=>Number.isSafeInteger(n)&&n>0).slice(0,100);
  try{const state=await withInstallmentDeadline(()=>window.NeoCloud.shopInstallmentQuotes({amounts,product_ids:visible.map(p=>p.id)}),6500);
   if(token===generation&&request===installmentRequest){
    installmentState=state;installmentReadFailed=false;
    if(demand){
     const cartTotal=['cart','address','payment'].includes(mode)&&address?.state?quote?.total_cents:null;
     const current=visible.find(p=>p.id===selected);
     if(cartTotal)queueInstallmentDemand({amount:cartTotal,state:address.state});
     else if(mode==='detail'&&current)queueInstallmentDemand({amount:displayPrice(current),product:current.id});
     else if(mode==='catalog'){
      visible.some(p=>queueInstallmentDemand({amount:displayPrice(p),product:p.id}));
     }
    }
   }
  }catch{
   if(token===generation&&request===installmentRequest)installmentReadFailed=true;
  }
 }
 function installmentDisplay(amount,expanded=false,scope=''){
  if(!Number.isSafeInteger(amount)||amount<1)return '';
  return `<div data-installment-amount="${amount}" data-expanded="${expanded}" data-installment-scope="${e(scope)}">${installmentContent(amount,expanded,scope)}</div>`;
 }
 function installmentContent(amount,expanded=false,scope=''){
  if(!installmentState&&installmentReadFailed)return '<span class="shop-installment-hint shop-installment-unavailable">Consulte o parcelamento no Mercado Pago</span>';
  if(installmentState?.enabled!==true||data?.settings?.payment_environment&&installmentState.environment&&data.settings.payment_environment!==installmentState.environment)return '';
  const {rows}=installmentRows(amount,installmentState.quotes);
  const policy=scope==='cart'?cartInstallmentPolicy:productInstallmentPolicies.get(scope);
  const grouped=new Map();
  for(const row of rows){
   if(row.installments<2||(row.buyer_rate===0)!==(row.total_cents===amount)||row.total_cents<amount)continue;
   const free=row.buyer_rate===0;
   if(policy?.enabled&&(row.installments>(policy.max||Infinity)||(free&&(policy.mode==='buyer'||(policy.mode==='seller'&&row.installments>policy.free)))))continue;
   const key=row.installments+(free?'f':'i');
   const plan=grouped.get(key);
   if(plan){plan.min=Math.min(plan.min,row.installment_cents);plan.max=Math.max(plan.max,row.installment_cents);}
   else grouped.set(key,{key,installments:row.installments,free,min:row.installment_cents,max:row.installment_cents});
  }
  const plans=[...grouped.values()].sort((a,b)=>a.installments-b.installments||Number(b.free)-Number(a.free));
  if(!plans.length&&demandActive?.token===generation&&demandActive?.amount===amount)return '<span class="shop-installment-hint" role="status">Atualizando parcelas…</span>';
  if(!plans.length)return '<span class="shop-installment-hint shop-installment-unavailable">Consulte o parcelamento no Mercado Pago</span>';
  const carried=scope==='cart'?[...new Set(cart.map(item=>installmentPreferences.get(item.product_id)))]:[];
  const preference=scope==='cart'?cartInstallmentPreference||(carried.length===1?carried[0]:null):installmentPreferences.get(scope);
  const chosen=grouped.get(preference);
  const best=chosen||plans[plans.length-1];
  const price=plan=>(plan.min!==plan.max?'a partir de ':'')+C.money(plan.min);
  const freeLabel=plan=>plan.free?'<small class="shop-installment-interest-free">sem juros</small>':'';
  const summary=(chosen?'':'Até ')+best.installments+'x '+(best.min===best.max?'de ':'')+price(best);
  const value=plan=>e(price(plan))+freeLabel(plan);
  const table='<div class="shop-installment-table"><table aria-label="Opções de parcelamento"><thead><tr><th>Parcelas</th><th>Valor da parcela</th></tr></thead><tbody>'+plans.map(plan=>`<tr data-installment-choice="${plan.key}"><td>${plan.installments}x</td><td><button type="button" class="shop-installment-choice" data-installment-key="${plan.key}" aria-label="${e(plan.installments+'x '+price(plan)+(plan.free?' sem juros':''))}" aria-pressed="${plan===chosen}">${value(plan)}</button></td></tr>`).join('')+'</tbody></table></div><p class="sub shop-installment-note">Cotação para este valor e cartões consultados. Confirme as condições no Mercado Pago.</p>';
  const label=e(summary)+freeLabel(best);
  if(!expanded)return '<details class="shop-installment-popover"><summary><span class="shop-installment-hint shop-installment-highlight">'+label+'</span><span class="shop-installment-chevron" aria-hidden="true"></span></summary><div class="shop-installment-bubble">'+table+'</div></details>';
  return '<details class="shop-installment-details"><summary><span class="shop-installment-highlight">'+label+'</span><span class="shop-installment-expand">Ver parcelas</span></summary>'+table+'</details>';
 }
 document.addEventListener('click',event=>{
  const choice=event.target.closest('[data-installment-choice]');
  const slot=choice?.closest('[data-installment-scope]');
  if(!slot?.dataset.installmentScope)return;
  const scope=slot.dataset.installmentScope,key=choice.dataset.installmentChoice;
  if(scope==='cart')cartInstallmentPreference=key;
  else installmentPreferences.set(scope,key);
  choice.closest('details').open=false;
  paintInstallmentSlots();
  slot.querySelector('summary')?.focus({preventScroll:true});
 });
 document.addEventListener('click',event=>{
  const current=event.target.closest?.('.shop-installment-popover');
  for(const open of document.querySelectorAll('.shop-installment-popover[open]'))if(open!==current)open.open=false;
 });
 function alignInstallmentBubble(popover){
  const bubble=popover.querySelector('.shop-installment-bubble');
  const card=popover.closest('.shop-product');
  card?.classList.toggle('shop-quote-open',popover.open);
  if(!bubble||!popover.open)return;
  const anchor=popover.getBoundingClientRect(),page=popover.closest('[data-shop-root]').getBoundingClientRect();
  const viewport=window.visualViewport;
  const leftEdge=Math.max(page.left,(viewport?.offsetLeft||0)+12);
  const rightEdge=Math.min(page.right,(viewport?.offsetLeft||0)+(viewport?.width||document.documentElement.clientWidth)-12);
  const width=Math.max(0,Math.min(220,Math.max(180,anchor.width),rightEdge-leftEdge));
  const left=Math.max(leftEdge,Math.min(anchor.left,rightEdge-width));
  const top=viewport?.offsetTop||0,height=viewport?.height||window.innerHeight;
  const below=top+height-anchor.bottom-16,above=anchor.top-top-16;
  const targetHeight=Math.min(300,height*.45);
  const placeAbove=below<targetHeight&&above>below;
  bubble.style.setProperty('--shop-bubble-left',(left-anchor.left)+'px');
  bubble.style.setProperty('--shop-bubble-width',width+'px');
  bubble.style.setProperty('--shop-bubble-height',Math.max(0,Math.min(targetHeight,placeAbove?above:below))+'px');
  bubble.classList.toggle('shop-bubble-above',placeAbove);
 }
 document.addEventListener('toggle',event=>{
  if(event.target.matches?.('.shop-installment-popover'))alignInstallmentBubble(event.target);
 },true);
 function resizeOpenInstallments(){
  for(const popover of document.querySelectorAll('.shop-installment-popover[open]'))alignInstallmentBubble(popover);
 }
 window.addEventListener?.('resize',resizeOpenInstallments);
 window.visualViewport?.addEventListener('resize',resizeOpenInstallments);
 document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return;
  const open=document.querySelector('.shop-installment-popover[open]');
  if(open){open.open=false;open.querySelector('summary')?.focus();}
 });

 const offerBadge=p=>{
  const o=activeOffer(p);if(!o)return '';
  const percent='-'+o.percent+'%',length=Math.min(72,percent.length*15);
  return `<span class="shop-offer-badge" role="img" aria-label="Oferta de ${e(o.percent)} por cento"><svg class="shop-offer-lettering" viewBox="0 0 100 100" width="100" height="100" aria-hidden="true" focusable="false"><text x="50" y="38" font-size="19" textLength="62" lengthAdjust="spacingAndGlyphs" fill="currentColor">OFERTA</text><text x="50" y="66" font-size="24" textLength="${length}" lengthAdjust="spacingAndGlyphs" fill="#fff">${e(percent)}</text></svg></span>`;
 };
 function offerPrice(p){const o=activeOffer(p);return o?`<div class="shop-offer-prices"><div class="shop-offer-original"><del>${C.money(o.base)}</del><span>-${e(o.percent)}%</span></div><strong class="shop-price">${C.money(o.sale)}</strong><small class="shop-offer-note">${o.unitLabel?'Desconto'+o.unitLabel+' · confira no carrinho':'Oferta para 1 un. · confira no carrinho'}</small></div>`:`<strong class="shop-price">${C.money(p.price_cents)}</strong>`;}
 function catalogue(){
  const basket=cart.length?`<div class="shop-mini-basket">${summary()}${button('cart','Ver carrinho completo','','primary full')}</div>`:'';
  return renderCatalogue({products:data.products,search,category,sort,support:homeSupport(context),basket,paymentHint:productPaymentHint,button});
 }
 function detail(){
  const p=data.products.find(p=>p.id===selected&&p.active&&p.shop_store_hidden!==true);
  if(!p)return empty('Produto indisponível','Volte ao catálogo para consultar os produtos disponíveis.');
  return renderDetail(p,{photoIndex,paymentHint:productPaymentHint,paymentFooter:homeSupport(context)+mp(),button});
 }
 function renderCatalogue({products: inventory, search, category, sort, support, basket, paymentHint, button, informational=false}){let products=inventory.filter(p=>p.active&&p.shop_store_hidden!==true&&(p.name+' '+p.description).toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR'))&&(!category||p.category===category));if(sort==='low')products.sort((a,b)=>displayPrice(a)-displayPrice(b));if(sort==='high')products.sort((a,b)=>displayPrice(b)-displayPrice(a));const categories=[...new Set(inventory.filter(p=>p.active&&p.shop_store_hidden!==true).map(p=>p.category))];return `<section class="card shop-hero"><div><span class="eyebrow">LOJA NEOPEP</span><h2>Encontre o que você procura.</h2>${support}</div><span class="shop-hero-bag">${bag}</span></section><form data-shop-search class="shop-search"><label class="sr-only" for="shopQuery">Buscar produtos</label><input id="shopQuery" name="q" type="search" placeholder="O que você procura?" value="${e(search)}">${informational?'<button type="submit" class="secondary">Buscar</button>':`<select name="sort" aria-label="Ordenar produtos"><option value="recent">Novidades</option><option value="low" ${sort==='low'?'selected':''}>Menor preço</option><option value="high" ${sort==='high'?'selected':''}>Maior preço</option></select>`}</form><div class="shop-categories">${button('category','Todos',`data-category="" aria-pressed="${!category}"`)}${categories.map(c=>button('category',e(c),`data-category="${e(c)}" aria-pressed="${category===c}"`)).join('')}</div><div class="shop-market-layout"><div class="shop-products">${products.map(p=>`<article class="card shop-product"><button class="shop-product-visual" data-shop="detail" data-id="${e(p.id)}" aria-label="Ver ${e(p.name)}">${offerBadge(p)}${p.photo_url?`<img class="shop-product-image" src="${e(p.photo_url)}" alt="${e(p.name)}" width="400" height="400" loading="lazy">`:bag}</button><div class="shop-product-copy"><small>${e(p.category)}</small><h3>${e(p.name)}</h3>${informational?'':`${offerPrice(p)}${paymentHint(p)}<div class="shop-product-footer"><span class="sub shop-product-stock">${p.stock>0?'Disponível em estoque':'Esgotado'}</span><div class="shop-product-actions">${button('buy','Comprar',`data-id="${e(p.id)}" ${p.stock<1?'disabled':''}`,'primary')}${button('add','＋ Carrinho',`data-id="${e(p.id)}" ${p.stock<1?'disabled':''}`)}</div></div>`}</div></article>`).join('')||empty('Seu catálogo está começando.','Os produtos publicados pela loja aparecerão aqui.')}</div>${basket}</div>`}
 function renderDetail(p, {photoIndex, paymentHint, paymentFooter, button, informational=false}){if(!p)return button('catalog','‹ Voltar aos produtos')+empty('Produto indisponível','Volte ao catálogo para consultar os produtos disponíveis.');const photos=p.photos?.length?p.photos:p.photo_url?[{url:p.photo_url}]:[],current=photos[photoIndex]||photos[0];return `${button('catalog','‹ Voltar aos produtos')}<section class="card shop-detail"><div><div class="shop-detail-photo">${offerBadge(p)}${current?.url?`<img src="${e(current.url)}" alt="${e(p.name)} — foto ${photoIndex+1}" width="600" height="600">`:bag}</div>${photos.length>1?`<div class="shop-gallery-thumbnails" aria-label="Fotos do produto">${photos.map((photo,index)=>button('gallery',photo.url?`<img src="${e(photo.url)}" alt="Foto ${index+1}" width="64" height="64">`:`${index+1}`,`data-index="${index}" aria-label="Ver foto ${index+1}" aria-pressed="${photoIndex===index}"`,'shop-gallery-thumb')).join('')}</div>`:''}</div><div class="shop-detail-copy"><span class="tag">${e(p.category)}</span><h2>${e(p.name)}</h2><p class="shop-description">${e(p.description)}</p>${informational?'':`${offerPrice(p)}${paymentHint(p,true)}<p class="sub">${p.stock>0?'Produto disponível':'Produto esgotado'}</p><div class="space shop-product-actions">${button('buy','Comprar agora',`data-id="${e(p.id)}" ${p.stock<1?'disabled':''}`,'primary')}${button('add','Adicionar ao carrinho',`data-id="${e(p.id)}" ${p.stock<1?'disabled':''}`)}</div>${paymentFooter}`}</div></section>`}
 function billingFields(){return `<h3 class="space">Dados de faturamento</h3><div class="shop-billing-fields"><label>Tipo de documento<select name="document_type" required><option value="CPF" ${address.document_type!=='CNPJ'?'selected':''}>CPF</option><option value="CNPJ" ${address.document_type==='CNPJ'?'selected':''}>CNPJ</option></select></label>${field('document_number',address.document_type==='CNPJ'?'CNPJ':'CPF','text',address.document_type==='CNPJ'?formatCNPJ(address.document_number||''):formatCPF(address.document_number||''),'required maxlength="18" inputmode="numeric" autocomplete="off"')}</div>`}
 const freshAddress=()=>({name:context.profileName||context.user?.user_metadata?.full_name||context.user?.user_metadata?.name||'',email:context.user?.email||'',document_type:'CPF',phone_country:'55',label:'Casa'});
 async function loadAddresses(){addressError='';try{savedAddresses=await window.NeoCloud.shopAddress('list');if(savedAddresses.length&&!address.id){address={...savedAddresses[0]};addressEditing=false}else if(!address.name){address={...freshAddress(),...address};addressEditing=true}}catch(err){savedAddresses=[];address={...freshAddress(),...address};addressEditing=true;if(!['PGRST202','42883'].includes(err.code))addressError='Os endereços salvos não puderam ser carregados. Você ainda pode preencher os dados abaixo.';}}
 function addressPicker(){if(!savedAddresses.length)return '';return `<div class="shop-saved-addresses"><div class="between"><h3>Endereço de entrega</h3>${button('new_address','＋ Adicionar outro','type="button"','secondary')}</div>${savedAddresses.map(a=>`<div class="shop-address-option ${address.id===a.id?'active':''}"><button type="button" class="shop-address-select" data-shop="select_address" data-id="${e(a.id)}"><strong>${e(a.label||'Casa')} ${a.is_default?'<span class="tag">Principal</span>':''}</strong><span>${e(a.street)}, ${e(a.number)} · ${e(a.city)}/${e(a.state)}</span></button><button type="button" class="icon-btn shop-address-edit" data-shop="edit_address" data-id="${e(a.id)}" aria-label="Editar ${e(a.label||'endereço')}">✎</button></div>`).join('')}</div>`}
 async function lookupCEP(value){const cep=digits(value,8),request=++cepRequest,status=document.querySelector('[data-cep-status]');if(cep.length!==8)return;if(status)status.textContent='Buscando endereço…';try{const response=await fetch(`https://viacep.com.br/ws/${cep}/json/`,{headers:{Accept:'application/json'}});if(!response.ok)throw Error();const result=await response.json();if(request!==cepRequest)return;if(result.erro)throw Error('CEP não encontrado.');address={...address,postal_code:cep,street:result.logradouro||address.street||'',district:result.bairro||address.district||'',city:result.localidade||address.city||'',state:result.uf||address.state||'',complement:address.complement||result.complemento||''};for(const name of ['street','district','city','state','complement']){const input=document.querySelector(`[data-shop-form=address] [name=${name}]`);if(input)input.value=address[name]||'';}if(status)status.textContent='Endereço preenchido pelo CEP. Confira o número e o complemento.';document.querySelector('[data-shop-form=address] [name=number]')?.focus();}catch(err){if(request===cepRequest&&status)status.textContent=err.message||'Não foi possível consultar o CEP. Preencha o endereço manualmente.';}}
 function addressEditor(){return `<form data-shop-form="address" class="space"><label>Identificação do endereço<select name="label" required><option ${address.label==='Casa'?'selected':''}>Casa</option><option ${address.label==='Trabalho'?'selected':''}>Trabalho</option><option ${!['Casa','Trabalho'].includes(address.label)?'selected':''}>Outro</option></select></label>${field('name','Nome completo ou razão social','text',address.name||'', 'required maxlength="100" autocomplete="shipping name"')}${field('email','E-mail de contato','email',address.email||context.user?.email||'','required maxlength="254" autocomplete="email"')}<div class="form-grid shop-contact-grid">${phoneField()}${field('postal_code','CEP','text',formatCEP(address.postal_code||''),'required maxlength="9" inputmode="numeric" autocomplete="shipping postal-code" placeholder="00000-000"')}<p class="shop-cep-status" data-cep-status role="status"></p></div>${field('street','Rua ou avenida','text',address.street||'','required maxlength="150" autocomplete="shipping address-line1"')}<div class="form-grid">${field('number','Número','text',address.number||'','required maxlength="20"')}${field('complement','Complemento (opcional)','text',address.complement||'','maxlength="100" autocomplete="shipping address-line2"')}${field('district','Bairro','text',address.district||'','required maxlength="100"')}${field('city','Cidade','text',address.city||'','required maxlength="100" autocomplete="shipping address-level2"')}</div><label>Estado<select name="state" required autocomplete="shipping address-level1"><option value="">Selecione</option>${['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'].map(s=>`<option value="${s}" ${address.state===s?'selected':''}>${s}</option>`).join('')}</select></label>${billingFields()}<label class="shop-accept"><input name="is_default" type="checkbox" ${address.is_default||!savedAddresses.length?'checked':''}> Usar como endereço principal</label><p class="notice error shop-address-error" data-address-error role="alert">${e(addressError)}</p><button class="primary full space">Salvar e continuar</button></form>`}
 function deliveryStep(){return `<h2>Onde você quer receber?</h2>${addressPicker()}${addressEditing||!savedAddresses.length?addressEditor():`${button('use_address','Usar este endereço','','primary full space')}`}`}
 function paymentStep(){const applied=quote?.coupon_code||quote?.discounts?.length?`<div class="shop-applied-discount"><strong>Desconto aplicado</strong>${quote.coupon_code?`<span>Cupom ${e(quote.coupon_code)}</span>`:''}${discountDetails(quote)}</div>`:'';return `<h2>Resumo da compra</h2>${applied}<div class="shop-address shop-payment-address"><div><strong>${e(address.label||'Endereço de entrega')}</strong><p>${e(address.name)}<br>${e(address.street)}, ${e(address.number)}${address.complement?' · '+e(address.complement):''}<br>${e(address.city)} / ${e(address.state)} · CEP ${e(formatCEP(address.postal_code))}</p></div>${button('address','Editar','type="button"','secondary')}</div><form data-shop-form="pay" class="shop-finalize"><input name="accept" type="hidden" value="on"><button class="primary full" ${!data.settings.payments_ready||!data.settings.shipping_ready?'disabled':''}>${data.settings.payments_ready?'Finalizar minha compra':'Pagamento indisponível'}</button></form>`}
 function checkout(){if(!cart.length&&!orderID)return empty('Seu carrinho está vazio','Escolha um produto para continuar.');const step=mode==='cart'?0:mode==='address'?1:2;return `<ol class="shop-steps">${['Carrinho','Entrega','Pagamento'].map((s,i)=>`<li class="${i===step?'active':''}"><button type="button" data-shop="${['cart','address','payment'][i]}" ${i===2&&step<2?'disabled':''}><b>${i+1}</b>${s}</button></li>`).join('')}</ol><div class="shop-checkout-layout"><section class="card">${mode==='cart'?`<h2>Confira seus produtos</h2>${cartLines()}${discountOptions()}${button('address','Continuar para entrega','','primary full space')}`:mode==='address'?`${deliveryStep()}`:`${paymentStep()}`}</section>${summary(mode==='address')}</div>`}
 function shippingLabelAllowed(o){return Boolean(o&&o.environment==='production'&&o.status==='paid'&&!['requested','approved'].includes(o.cancellation_status));}
 function shippingLabelHTML(o,settings){
  const a=o.address||{},required=['name','street','number','district','city','state','postal_code'];
  if(!shippingLabelAllowed(o))throw Error('Etiqueta disponível somente para pedidos reais pagos, sem cancelamento pendente ou aprovado.');
  if(required.some(k=>!String(a[k]??'').trim())||String(a.postal_code).replace(/\D/g,'').length!==8)throw Error('Confira os dados completos de entrega antes de gerar a etiqueta.');
  if(!String(settings?.seller_name||'').trim()||!String(settings?.business_address||'').trim())throw Error('Configure o nome e o endereço completo do remetente em Entrega e condições.');
  return `<article class="shop-label-print"><header><div><strong>NEOPEP</strong><span>ETIQUETA DE ENVIO</span><small>Pedido ${e(o.id.slice(0,8).toUpperCase())}</small></div>${window.NeoOrderQR.svg(o.id)}</header><section><h3>DESTINATÁRIO</h3><strong class="shop-label-name">${e(a.name)}</strong><p>${e(a.street)}, ${e(a.number)}${a.complement?' · '+e(a.complement):''}</p><p>Bairro: ${e(a.district)}</p><p>${e(a.city)} / ${e(a.state)} · Brasil</p><p class="shop-label-cep">CEP ${e(formatCEP(a.postal_code))}</p>${a.phone?`<p>Telefone: ${e(a.phone)}</p>`:''}</section><section><h3>REMETENTE</h3><strong>${e(settings.seller_name)}</strong><p class="shop-label-sender">${e(settings.business_address)}</p></section><footer>${o.tracking?`<strong>Rastreio: ${e(o.tracking)}</strong>`:'<span>Identificação interna · sem código de postagem</span>'}</footer></article>`;
 }
 const ordersAdmin=()=>mode==='manage_orders'&&data?.can_manage&&data.can_manage_orders!==false;
 const orderTools=()=>data?.shop_extensions?.shipping_batch_qr===true;
 const archiveReady=()=>data?.shop_extensions?.order_archive===true;
 const canArchiveTest=o=>o?.environment==='test'&&!o.test_archived&&!['awaiting_payment','pending'].includes(o.status);
 async function reloadTestOrders(){const token=generation,rows=await rpc('test_orders_archive_list');if(token!==generation||!ordersAdmin())return;orders=[...orders.filter(o=>o.environment!=='test'),...rows];}
 async function changeTestArchive(action,id){if(!ordersAdmin()||!archiveReady())throw Error('Arquivamento indisponível. Atualize o aplicativo e o servidor.');const restore=action==='restore_test_orders',all=!id;const o=orders.find(o=>o.id===id);if(!all&&(restore?!(o?.environment==='test'&&o.test_archived):!canArchiveTest(o)))throw Error('Somente pedidos de teste elegíveis podem ser alterados.');if(!window.confirm(restore?(all?'Restaurar todos os testes arquivados?':'Restaurar este pedido de teste?'):(all?'Arquivar todos os pedidos de teste encerrados? Nenhum pagamento ou estoque será alterado.':'Arquivar este pedido de teste? O registro financeiro será preservado.')))return;const token=generation;await rpc(action,all?{all:true}:{id});if(token!==generation||!ordersAdmin())return;await reloadTestOrders();}
 function labelLayout(width,height,paper){
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<65||width>210||height<90||height>297)throw Error('Informe largura de 65 a 210 mm e altura de 90 a 297 mm.');
  if(paper==='label')return {width,height,paperWidth:width,paperHeight:height,margin:0,gap:0,cols:1,rows:1,perPage:1};
  const margin=4,gap=2,cols=Math.floor((210-2*margin+gap)/(width+gap)),rows=Math.floor((297-2*margin+gap)/(height+gap));
  if(cols<1||rows<1)throw Error('Esse tamanho não cabe na A4 com margens. Selecione papel de etiqueta.');
  return {width,height,paperWidth:210,paperHeight:297,margin,gap,cols,rows,perPage:cols*rows};
 }
 // Generate an offline PDF with one rasterized page per sheet. No customer data leaves the device.
 async function labelPdf(orders,settings,layout){
  const scale=8,enc=new TextEncoder(),chunks=[],offsets=[0];let length=0;
  const add=value=>{const bytes=typeof value==='string'?enc.encode(value):value;chunks.push(bytes);length+=bytes.length;};
  const obj=(n,value)=>{offsets[n]=length;add(n+' 0 obj\n');add(value);add('\nendobj\n');};
  const pt=n=>(n*72/25.4).toFixed(3),pages=Math.ceil(orders.length/layout.perPage);
  add('%PDF-1.4\n');obj(1,'<< /Type /Catalog /Pages 2 0 R >>');obj(2,'<< /Type /Pages /Count '+pages+' /Kids ['+Array.from({length:pages},(_,i)=>(3+i*3)+' 0 R').join(' ')+'] >>');
  for(let page=0;page<pages;page++){
   const canvas=document.createElement('canvas');canvas.width=Math.round(layout.paperWidth*scale);canvas.height=Math.round(layout.paperHeight*scale);
   const ctx=canvas.getContext('2d');if(!ctx)throw Error('PDF indisponível. Use Imprimir.');
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.scale(scale,scale);ctx.textBaseline='top';
   for(const [i,o] of orders.slice(page*layout.perPage,(page+1)*layout.perPage).entries()){
    const x=layout.margin+(i%layout.cols)*(layout.width+layout.gap),y=layout.margin+Math.floor(i/layout.cols)*(layout.height+layout.gap);
    ctx.save();ctx.translate(x,y);ctx.strokeStyle='#333';ctx.lineWidth=.2;ctx.strokeRect(.2,.2,layout.width-.4,layout.height-.4);
    const a=o.address||{},pad=4,w=layout.width-pad*2;let cursor=pad;
    function line(value,size=3.2,bold=false,maxWidth=w){
     ctx.font=(bold?'bold ':'')+size+'px Arial';ctx.fillStyle='#111';
     const words=String(value??'').split(/\s+/),rows=[];let row='';
     for(const word of words){if(row&&ctx.measureText(row+' '+word).width>maxWidth){rows.push(row);row='';}for(const char of (row?' ':'')+word){if(row&&ctx.measureText(row+char).width>maxWidth){rows.push(row);row='';}row+=char;}}if(row)rows.push(row);
     for(const part of rows){if(cursor+size+1>layout.height-pad)throw Error('Os dados não cabem na etiqueta. Aumente a altura ou a largura.');ctx.fillText(part,pad,cursor);cursor+=size+1;}
    }
    const qr=window.NeoOrderQR.svg(o.id).replace('<svg ','<svg width="256" height="256" '),img=new Image(),url=URL.createObjectURL(new Blob([qr],{type:'image/svg+xml'}));try{img.src=url;await img.decode();ctx.drawImage(img,layout.width-pad-23,pad,23,23);}finally{URL.revokeObjectURL(url);}
    line('NEOPEP',5,true,w-25);line('ETIQUETA DE ENVIO',2.8,true,w-25);line('Pedido '+o.id.slice(0,8).toUpperCase(),3,false,w-25);cursor=Math.max(cursor,pad+25);
    line('DESTINATÁRIO',3,true);line(a.name,4,true);line(a.street+', '+a.number+(a.complement?' · '+a.complement:''));line('Bairro: '+a.district);line(a.city+' / '+a.state+' · Brasil');line('CEP '+formatCEP(a.postal_code),4,true);if(a.phone)line('Telefone: '+a.phone);
    cursor+=2;line('REMETENTE',3,true);line(settings.seller_name,3.5,true);line(settings.business_address);cursor+=2;line(o.tracking?'Rastreio: '+o.tracking:'Identificação interna · sem código de postagem',2.6);ctx.restore();
   }
   const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('Não foi possível gerar PDF.')),'image/jpeg',.96)),bytes=new Uint8Array(await blob.arrayBuffer()),n=3+page*3;
   obj(n,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+pt(layout.paperWidth)+' '+pt(layout.paperHeight)+'] /Resources << /XObject << /Im0 '+(n+1)+' 0 R >> >> /Contents '+(n+2)+' 0 R >>');
   offsets[n+1]=length;add((n+1)+' 0 obj\n<< /Type /XObject /Subtype /Image /Width '+canvas.width+' /Height '+canvas.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+bytes.length+' >>\nstream\n');add(bytes);add('\nendstream\nendobj\n');
   const draw='q '+pt(layout.paperWidth)+' 0 0 '+pt(layout.paperHeight)+' 0 0 cm /Im0 Do Q\n';obj(n+2,'<< /Length '+enc.encode(draw).length+' >>\nstream\n'+draw+'endstream');canvas.width=canvas.height=1;
  }
  const xref=length;add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');for(let i=1;i<offsets.length;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
  return new File(chunks,'etiquetas-neopep.pdf',{type:'application/pdf'});
 }
 async function openShippingLabels(ids){
  if(!ordersAdmin())throw Error('Acesso administrativo obrigatório.');
  const token=generation,latest=await rpc(orderTools()?'shipping_label_orders':'manage_orders');if(token!==generation||!ordersAdmin())return;
  const selected=[...new Set(ids)].map(id=>latest.find(o=>o.id===id));
  if(!selected.length||selected.some(o=>!shippingLabelAllowed(o)))throw Error('Selecione somente pedidos reais pagos, sem cancelamento.');
  const settings={...data.settings},html=selected.map(o=>shippingLabelHTML(o,settings));
  document.querySelector('[data-shop-label-dialog]')?.remove();
  const d=document.createElement('dialog');d.dataset.shopLabelDialog='';d.className='shop-label-dialog';d.setAttribute('aria-label','Etiquetas de envio');
  d.innerHTML='<div class="shop-label-actions"><button type="button" class="secondary" data-label-close>Fechar</button><button type="button" class="primary" data-label-print>Imprimir</button><button type="button" class="secondary" data-label-share>Compartilhar PDF</button></div><div class="shop-label-config"><label>Papel<select data-label-paper><option value="a4">A4 · retrato</option><option value="label">Etiqueta individual</option></select></label><label>Predefinição<select data-label-preset><option value="a4">¼ A4 (com margens)</option><option value="a6">A6 · 105 × 148 mm</option><option value="100150">100 × 150 mm</option><option value="custom">Personalizado</option></select></label><label>Largura (mm)<input data-label-width type="number" min="65" max="210" step="0.5" value="100"></label><label>Altura (mm)<input data-label-height type="number" min="90" max="297" step="0.5" value="143"></label></div><p data-label-status role="status" class="sub"></p><div class="shop-label-pages"></div><p class="sub shop-label-instruction">Imprima em tamanho real (100%), sem cabeçalhos do navegador. QR interno NeoPep; não é código de postagem. Se não houver impressora, use Compartilhar PDF.</p>';
  const q=key=>d.querySelector('[data-label-'+key+']'),status=q('status'),print=q('print'),share=q('share'),style=document.createElement('style');
  d.append(style);let layout=null,pdf=null,revision=0,closed=false;
  const active=()=>!closed&&token===generation&&ordersAdmin()&&d.open;
  function update(){
   revision++;pdf=null;share.disabled=true;print.disabled=true;layout=null;
   try{
    layout=labelLayout(Number(q('width').value),Number(q('height').value),q('paper').value);
    const l=layout,vars={'width':l.width,'height':l.height,'paper-width':l.paperWidth,'paper-height':l.paperHeight,'margin':l.margin,'gap':l.gap};for(const [k,v] of Object.entries(vars))d.style.setProperty('--label-'+k,v+'mm');d.style.setProperty('--label-cols',String(l.cols));
    style.textContent='@page neo-custom-label {size:'+l.paperWidth+'mm '+l.paperHeight+'mm;margin:0}';
    d.querySelector('.shop-label-pages').innerHTML=Array.from({length:Math.ceil(html.length/l.perPage)},(_,i)=>'<div class="shop-label-sheet">'+html.slice(i*l.perPage,(i+1)*l.perPage).join('')+'</div>').join('');
    status.textContent=l.perPage+' etiqueta(s) por página · '+Math.ceil(html.length/l.perPage)+' página(s) · '+l.width+' × '+l.height+' mm.';
    print.disabled=false;share.disabled=false;
   }catch(err){status.textContent=err.message;d.querySelector('.shop-label-pages').replaceChildren();}
  }
  q('preset').onchange=()=>{const preset=q('preset').value;if(preset==='custom')return;const sizes={a4:[100,143,'a4'],a6:[105,148,'label'],100150:[100,150,'label']},v=sizes[preset];q('width').value=v[0];q('height').value=v[1];q('paper').value=v[2];update();};
  for(const key of ['width','height','paper'])q(key).onchange=()=>{q('preset').value='custom';update();};
  q('close').onclick=()=>d.close();
  print.onclick=()=>{if(!active()||!layout)return;const overflow=[...d.querySelectorAll('.shop-label-print')].some(el=>el.scrollHeight>el.clientHeight+2);if(overflow){status.textContent='Os dados não cabem. Aumente as dimensões da etiqueta.';return;}if(typeof window.print==='function')window.print();else share.click();};
  share.onclick=async()=>{if(!active()||!layout)return;const v=revision;try{if(!pdf){share.disabled=true;status.textContent='Preparando PDF local…';const file=await labelPdf(selected,settings,layout);if(!active()||revision!==v)return;pdf=file;status.textContent='PDF pronto. Toque novamente para compartilhar.';share.disabled=false;return;}if(navigator.canShare?.({files:[pdf]})&&navigator.share){await navigator.share({files:[pdf],title:'Etiquetas NeoPep'});}else{const url=URL.createObjectURL(pdf),a=document.createElement('a');a.href=url;a.download=pdf.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);status.textContent='PDF salvo. Abra o arquivo para imprimir ou compartilhar.';}}catch(err){if(active()&&err.name!=='AbortError')status.textContent=err.message||'Não foi possível compartilhar.';}finally{if(active()&&revision===v)share.disabled=false;}};
  d.addEventListener('close',()=>{closed=true;pdf=null;d.remove();},{once:true});document.body.append(d);d.showModal();update();
 }
 function openShippingLabel(o){return openShippingLabels([o?.id]);}
 async function openLabelQueue(){
  if(!ordersAdmin())throw Error('Acesso administrativo obrigatório.');
  const token=generation,latest=await rpc(orderTools()?'shipping_label_orders':'manage_orders');if(token!==generation||!ordersAdmin())return;
  document.querySelector('[data-shop-queue-dialog]')?.remove();
  const candidates=latest.filter(shippingLabelAllowed),d=document.createElement('dialog');d.dataset.shopQueueDialog='';d.className='shop-label-dialog';d.setAttribute('aria-label','Fila de etiquetas');
  d.innerHTML=`<div class="between"><h2>Etiquetas de envio</h2><button type="button" class="icon-btn" data-queue-close aria-label="Fechar">×</button></div><p class="sub">Pedidos pagos a enviar vêm selecionados. Marque outros pedidos para reimprimir.</p><div class="shop-label-actions"><button type="button" class="secondary" data-queue-all>Selecionar todos</button><button type="button" class="text-btn" data-queue-none>Limpar seleção</button></div><div class="shop-label-queue">${candidates.map(o=>`<label class="shop-label-queue-row"><input type="checkbox" data-queue-id="${e(o.id)}" ${o.fulfillment==='processing'?'checked':''}><span><strong>Pedido ${e(o.id.slice(0,8).toUpperCase())}</strong><small>${e(o.address?.name||'')} · ${e(o.address?.city||'')} / ${e(o.address?.state||'')} · ${e({processing:'A enviar',dispatched:'Enviado',delivered:'Entregue'}[o.fulfillment]||'Pago')}</small></span></label>`).join('')||'<p class="sub">Nenhum pedido real pago disponível.</p>'}</div><p data-queue-error role="alert" class="sub"></p><button type="button" class="primary full" data-queue-print>Imprimir selecionadas</button>`;
  const boxes=()=>[...d.querySelectorAll('[data-queue-id]')],print=d.querySelector('[data-queue-print]');
  const sync=()=>{const n=boxes().filter(x=>x.checked).length;print.disabled=!n;print.textContent='Imprimir selecionadas ('+n+')';};
  d.onchange=sync;d.querySelector('[data-queue-all]').onclick=()=>{boxes().forEach(x=>x.checked=true);sync()};d.querySelector('[data-queue-none]').onclick=()=>{boxes().forEach(x=>x.checked=false);sync()};d.querySelector('[data-queue-close]').onclick=()=>d.close();
  print.onclick=async()=>{const ids=boxes().filter(x=>x.checked).map(x=>x.dataset.queueId);print.disabled=true;try{await openShippingLabels(ids);if(token===generation)d.close();}catch(err){d.querySelector('[data-queue-error]').textContent=err.message;sync();}};
  d.addEventListener('close',()=>d.remove(),{once:true});document.body.append(d);d.showModal();sync();
 }
 const qrIcon='<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h3v3h-3zM21 15v6h-6M12 3v3M12 12h3M3 12h3M12 21v-3"/></svg>';
 function openOrderScanner(){
  if(!ordersAdmin())throw Error('Acesso administrativo obrigatório.');
  stopOrderScanner?.();const token=generation,d=document.createElement('dialog');d.dataset.shopScanner='';d.className='shop-label-dialog shop-scanner-full';d.setAttribute('aria-label','Ler QR Code do pedido');
  d.innerHTML='<div class="shop-scan-stage"><video data-scan-video playsinline muted hidden></video><canvas hidden></canvas><span class="shop-scan-target" aria-hidden="true"></span></div><div class="shop-scan-top between"><h2>Identificar pedido</h2><button type="button" class="icon-btn" data-scan-close aria-label="Fechar">×</button></div><div class="shop-scan-bottom"><p data-scan-status role="status" class="sub">Abrindo câmera…</p><div class="shop-label-actions"><button type="button" class="secondary" data-scan-camera>Reabrir câmera</button><label class="secondary shop-scan-file">Carregar foto<input type="file" accept="image/*" data-scan-file hidden></label></div><details><summary>Digitar código manualmente</summary><label>Código do pedido<input data-scan-code placeholder="Código do pedido" autocomplete="off"></label><button type="button" class="secondary full" data-scan-search>Localizar pedido</button></details></div>';
  const video=d.querySelector('video'),canvas=d.querySelector('canvas'),status=d.querySelector('[data-scan-status]');let stream=null,loop=0,closed=false,looking=false,starting=false,cameraEpoch=0;
  const active=()=>!closed&&token===generation&&ordersAdmin()&&d.open;
  const stopCamera=()=>{cameraEpoch++;clearTimeout(loop);stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;video.hidden=true;};
  const close=()=>{if(closed)return;closed=true;stopCamera();document.removeEventListener('visibilitychange',visibility);if(d.open)d.close();d.remove();if(stopOrderScanner===close)stopOrderScanner=null;};
  const visibility=()=>{if(document.visibilityState!=='visible')stopCamera();};
  stopOrderScanner=close;document.addEventListener('visibilitychange',visibility);
  async function locate(value){
   if(!active()||looking)return;const id=window.NeoOrderQR.parse(value),short=/^[0-9a-f]{8}$/i.test(String(value).trim())?String(value).trim().toLowerCase():null;
   if(!id&&!short){status.textContent='QR inválido. Use o código NeoPep ou os 8 caracteres do pedido.';return;}
   looking=true;stopCamera();status.textContent='Localizando pedido…';
   try{
    const rows=await rpc(orderTools()?'order_qr_lookup':'manage_orders',orderTools()?{code:id||short}:{});if(!active())return;const found=rows.filter(o=>id?o.id.toLowerCase()===id:o.id.toLowerCase().startsWith(short));
    if(found.length!==1){status.textContent=found.length?'Código abreviado ambíguo. Use o QR completo.':'Pedido não encontrado neste ambiente.';return;}
    const order=found[0];orders=[order,...orders.filter(o=>o.id!==order.id)];orderEnvironment=order.environment==='test'?(order.test_archived?'archived':'test'):'production';orderFilter='all';orderSearch=order.id;close();draw();
    requestAnimationFrame(()=>{const card=[...document.querySelectorAll('[data-shop-order-id]')].find(el=>el.dataset.shopOrderId===order.id);card?.scrollIntoView({block:'center',behavior:'smooth'});card?.classList.add('shop-order-located');});
   }catch(err){if(active())status.textContent=err.message||'Não foi possível localizar o pedido.';}finally{looking=false;}
  }
  function frame(){if(!active()||!stream)return;try{if(video.readyState>=2){const v=window.NeoOrderQR.decode(canvas,video,video.videoWidth,video.videoHeight);if(v){void locate(v);if(looking)return;}}}catch(err){status.textContent=err.message;stopCamera();return;}loop=setTimeout(frame,200);}
  d.querySelector('[data-scan-camera]').onclick=async()=>{if(starting||stream||!active())return;starting=true;const epoch=++cameraEpoch;try{if(!navigator.mediaDevices?.getUserMedia)throw Error('Câmera indisponível. Use uma foto ou o código manual.');const acquired=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(!active()||epoch!==cameraEpoch||document.visibilityState!=='visible'){acquired.getTracks().forEach(t=>t.stop());return;}stream=acquired;video.srcObject=stream;video.hidden=false;await video.play();if(!active()||epoch!==cameraEpoch)return;status.textContent='Aponte a câmera para o QR da etiqueta.';frame();}catch(err){stopCamera();if(active())status.textContent='Não foi possível abrir a câmera. Use Ler foto ou digite o código.';}finally{starting=false;}};
  d.querySelector('[data-scan-file]').onchange=async event=>{const file=event.target.files?.[0];if(!file||!active())return;if(file.size>20*1024*1024){status.textContent='Selecione uma foto de até 20 MB.';return;}stopCamera();const url=URL.createObjectURL(file);try{const image=new Image();image.src=url;await image.decode();if(!active())return;const value=window.NeoOrderQR.decode(canvas,image,image.naturalWidth,image.naturalHeight);if(value)await locate(value);else status.textContent='QR não encontrado na foto. Tente uma foto mais próxima.';}catch{if(active())status.textContent='Não foi possível ler a foto.';}finally{URL.revokeObjectURL(url);event.target.value='';}};
  d.querySelector('[data-scan-search]').onclick=()=>void locate(d.querySelector('[data-scan-code]').value);d.querySelector('[data-scan-code]').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();void locate(event.target.value);}};d.querySelector('[data-scan-close]').onclick=close;d.addEventListener('close',close,{once:true});document.body.append(d);d.showModal();void d.querySelector('[data-scan-camera]').onclick();
 }
 let shopNoticeSettings=null,shopNoticeList=[],shopNoticeBusy=false;
 async function readShopNoticeSettings(){if(!internalPurchaseNotices)return;const token=generation;try{const r=await window.NeoCloud.shopCustomerNotices('settings');if(token===generation)shopNoticeSettings=r;}catch{if(token===generation)shopNoticeSettings=null;}}
 async function readShopNoticeList(){if(!internalPurchaseNotices)return;const token=generation;try{const rows=await window.NeoCloud.shopCustomerNotices('read');if(token===generation)shopNoticeList=Array.isArray(rows)?rows:[];}catch{if(token===generation)shopNoticeList=[];}}
 function shopNoticePanel(){if(!internalPurchaseNotices)return '';return shopNoticeSettings?'<section class="card space"><h3>Notificações de compra</h3><p class="sub">Confirmação interna de pagamento ativa. '+(shopNoticeSettings.homologated?(shopNoticeSettings.enabled?'Lembretes automáticos ativados.':'Lembretes automáticos desativados.'):'Lembretes automáticos aguardam homologação de entrega push.')+'</p><label class="shop-accept"><input type="checkbox" data-shop-reminder-toggle '+(shopNoticeSettings.enabled?'checked':'')+' '+(shopNoticeBusy||!shopNoticeSettings.homologated?'disabled':'')+'> Enviar lembretes de pagamento pendente</label><p class="sub">Até dois lembretes por pedido, incluindo os manuais. Não envia após expiração ou durante análise.</p><p role="status" data-shop-notice-status></p></section>':'';
 }
 function shopCustomerNoticePanel(){if(!internalPurchaseNotices)return '';const rows=shopNoticeList.filter(n=>n.kind==='paid'||Date.parse(n.expires_at)>Date.now()).slice(0,10);return rows.length?'<details class="card space" open><summary>Avisos das suas compras</summary>'+rows.map(n=>'<div class="shop-total"><div><strong>'+e(n.kind==='paid'?'Compra confirmada':'Pagamento pendente')+'</strong><small class="sub">Pedido '+e(n.order_id.slice(0,8).toUpperCase())+' · '+e(new Date(n.created_at).toLocaleString('pt-BR'))+'</small></div><button type="button" class="text-btn" data-shop-notice-seen="'+e(n.id)+'" data-notice-order="'+e(n.order_id)+'">'+(n.read_at?'Ver pedido':'Abrir aviso')+'</button></div>').join('')+'</details>':'';}
 document.addEventListener('change',async ev=>{const t=ev.target;if(!internalPurchaseNotices||!shopNoticeSettings?.homologated||!t.matches('[data-shop-reminder-toggle]')||shopNoticeBusy)return;shopNoticeBusy=true;t.disabled=true;const token=generation,requested=t.checked;try{const r=await window.NeoCloud.shopCustomerNotices('save',{enabled:requested});if(token===generation){shopNoticeSettings=r;const m=document.querySelector('[data-shop-notice-status]');if(m)m.textContent='Preferência salva.';}}catch(err){if(token===generation&&t.isConnected){t.checked=!requested;const m=document.querySelector('[data-shop-notice-status]');if(m)m.textContent=err.message||'Não foi possível salvar.';}}finally{if(token===generation){shopNoticeBusy=false;t.disabled=false;}}});
 document.addEventListener('click',async ev=>{const b=ev.target.closest('[data-shop-manual-reminder],[data-shop-notice-seen]');if(!internalPurchaseNotices||!b||b.disabled)return;if(b.hasAttribute('data-shop-manual-reminder')&&!shopNoticeSettings?.homologated)return;const token=generation;b.disabled=true;try{if(b.hasAttribute('data-shop-manual-reminder')){const r=await window.NeoCloud.shopCustomerNotices('remind',{order_id:b.dataset.shopManualReminder});if(token===generation&&b.isConnected)b.textContent=r.queued?'Lembrete registrado':'Indisponível agora';}else{await window.NeoCloud.shopCustomerNotices('seen',{id:b.dataset.shopNoticeSeen});if(token!==generation)return;await readShopNoticeList();draw();window.NeoNotifications?.refresh(true);const id=b.dataset.noticeOrder;document.querySelector('[data-shop-order-id="'+id+'"]')?.scrollIntoView({block:'center',behavior:'smooth'});}}catch(err){if(token===generation)report(err.message||'Não foi possível concluir.');}finally{if(token===generation)b.disabled=false;}});

 function orderCards(manage=false){const returned=paymentReturned&&!manage&&owner&&window.NeoCloud?.user?.id===owner?orders.find(o=>o.id===paymentReturnOrder):null,returnNotice=returned?`<div class="notice ${['paid','test_paid'].includes(returned.status)?'':'shop-payment-wait'}"><strong>${['paid','test_paid'].includes(returned.status)?'Pagamento confirmado':'Confirmando seu pagamento'}</strong><p>${['paid','test_paid'].includes(returned.status)?'Seu pedido foi atualizado com sucesso.':'A confirmação pode levar alguns instantes. Você pode fechar esta tela e voltar ao NeoPep instalado.'}</p>${button('refresh','Atualizar pedido','','secondary')}</div>`:'';return `${returnNotice}${button(manage?'manage':'catalog','‹ Voltar')}${!manage?shopCustomerNoticePanel():''}<div class="shop-orders-head"><h2>${manage?'Pedidos da loja':'Meus pedidos'}</h2>${manage?`<div class="shop-orders-tools" role="group" aria-label="Ferramentas dos pedidos">${button('shipping_labels','Etiquetas','','secondary')}${button('export_orders','Exportar','aria-label="Exportar pedidos" title="Exportar pedidos"','secondary')}${button('scan_order',qrIcon+'<span>QR Code</span>','aria-label="Ler QR Code do pedido" title="Ler QR Code do pedido"','secondary shop-orders-scan')}</div>`:''}</div>${manage?orderDashboard()+`<label class="shop-order-search"><span class="sr-only">Buscar pedidos</span><input data-order-search type="search" value="${e(orderSearch)}" placeholder="Buscar por pedido, nome, CPF/CNPJ ou endereço"></label>`:''}${filteredOrders(manage).map(o=>`<article class="card shop-order" data-shop-order-id="${e(o.id)}"><div class="between"><div><strong>Pedido ${e(o.id.slice(0,8).toUpperCase())}</strong><small class="sub">${e(new Date(o.created_at).toLocaleString('pt-BR'))}</small></div><span class="tag shop-order-status status-${e(o.status)}">${o.environment==='test'?'TESTE · ':''}${e(statusNames[o.status]||o.status)}</span></div>${manage&&o.customer_email?`<p class="sub">Cliente: ${e(o.customer_email)}</p>`:''}${o.items.map(i=>`<div class="shop-total"><span>${e(i.name)} × ${i.quantity}</span><b>${C.money(i.unit_price_cents*i.quantity)}</b></div>`).join('')}${discountDetails(o)}<div class="shop-total shop-grand"><span>Total com entrega</span><b>${C.money(o.total_cents)}</b></div>${o.tracking?`<p class="shop-tracking"><strong>Rastreio:</strong> ${e(o.tracking)} ${o.tracking_url?`<a href="${e(o.tracking_url)}" target="_blank" rel="noopener">Acompanhar entrega</a>`:''}</p>`:''}<details><summary>Dados de entrega</summary><p>${e(o.address?.name||'')}<br>${e(o.address?.street||'')}, ${e(o.address?.number||'')}${o.address?.complement?' · '+e(o.address.complement):''} · ${e(o.address?.district||'')}<br>${e(o.address?.city||'')} / ${e(o.address?.state||'')} · ${e(formatCEP(o.address?.postal_code||''))}<br>${e(o.address?.phone||'')} · ${e(o.address?.email||'')}${manage&&(o.billing_document_number||o.address?.document_number)?`<br>${e(o.billing_document_type||o.address?.document_type||'Documento')}: ${e(o.billing_document_number||o.address?.document_number)}`:''}</p></details>${o.cancellation_status==='requested'?`<div class="notice error shop-cancellation"><strong>Cancelamento solicitado</strong><p>${e(o.cancellation_reason||'Solicitação do cliente.')}</p>${manage?`<label>Observação da loja<input data-cancel-note="${e(o.id)}" maxlength="500" placeholder="Informe a decisão ao cliente"></label><div class="shop-admin-actions">${button('cancel_approve','Aprovar',`data-id="${e(o.id)}"`,'primary')}${button('cancel_reject','Recusar',`data-id="${e(o.id)}"`,'secondary')}</div>`:''}</div>`:o.cancellation_status==='approved'?'<p class="notice">Cancelamento aprovado pela loja.</p>':o.cancellation_status==='rejected'?`<p class="notice">Cancelamento não aprovado. ${e(o.cancellation_note||'')}</p>`:''}${newFinancialFeatures&&manage&&o.status==='awaiting_payment'&&o.cancellation_status==='none'&&Date.parse(o.expires_at)>Date.now()?`<button type="button" class="secondary" data-shop-manual-reminder="${e(o.id)}">Lembrar pagamento</button>`:''}${!manage&&['awaiting_payment','pending'].includes(o.status)?`<div class="shop-order-actions">${button('resume','Continuar pagamento',`data-id="${e(o.id)}"`,'primary')}${button('cancel_order','Cancelar pedido',`data-id="${e(o.id)}"`,'secondary')}</div>`:''}${newFinancialFeatures&&!manage&&o.status==='expired'&&o.cancellation_status==='none'&&data.shop_extensions?.payment_renewal===true?`<div class="shop-order-actions"><p class="sub">A reserva de uma hora terminou. Confira a disponibilidade para retomar.</p>${button('renew_payment','Verificar estoque e pagar',`data-id="${e(o.id)}"`,'primary')}</div>`:''}${!manage&&['paid','test_paid'].includes(o.status)&&o.fulfillment!=='delivered'&&o.cancellation_status==='none'?button('request_cancel','Solicitar cancelamento',`data-id="${e(o.id)}"`,'secondary space'):''}${manage&&archiveReady()&&canArchiveTest(o)?button('archive_test','Arquivar teste',`data-id="${e(o.id)}"`,'secondary space'):''}${manage&&archiveReady()&&o.environment==='test'&&o.test_archived?button('restore_test','Restaurar teste',`data-id="${e(o.id)}"`,'secondary space'):''}${manage&&shippingLabelAllowed(o)?button('shipping_label',o.fulfillment==='processing'?'Imprimir etiqueta':'Reimprimir etiqueta',`data-id="${e(o.id)}"`,'secondary space'):''}${manage&&['paid','test_paid','paid_review'].includes(o.status)?`<form data-shop-form="fulfill" data-id="${e(o.id)}" class="space"><label>Status do envio<select name="fulfillment">${[['processing','Em preparação'],['dispatched','Enviado'],['delivered','Entregue']].map(([id,label])=>`<option value="${id}" ${id===o.fulfillment?'selected':''}>${label}</option>`).join('')}</select></label>${field('tracking','Código de rastreamento','text',o.tracking||'','maxlength="150"')}${field('tracking_url','Link para acompanhar','url',o.tracking_url||'','maxlength="500" placeholder="https://..."')}<button class="secondary space">Salvar envio</button></form>`:''}</article>`).join('')||empty('Nenhum pedido por aqui','Seus pedidos aparecerão após iniciar uma compra.')}`}
 const operationalOrders=()=>orders.filter(o=>orderEnvironment==='archived'?o.environment==='test'&&o.test_archived:orderEnvironment==='test'?o.environment==='test'&&!o.test_archived:o.environment==='production');
 function orderStats(){const scoped=operationalOrders(),paid=scoped.filter(o=>['paid','test_paid','paid_review'].includes(o.status)),processing=paid.filter(o=>o.fulfillment==='processing'),dispatched=paid.filter(o=>o.fulfillment==='dispatched'),delivered=paid.filter(o=>o.fulfillment==='delivered'),pending=scoped.filter(o=>['awaiting_payment','pending'].includes(o.status)),cancel=scoped.filter(o=>o.cancellation_status==='requested');return {total:scoped.length,paid:paid.length,processing:processing.length,dispatched:dispatched.length,delivered:delivered.length,pending:pending.length,cancel:cancel.length}}
 function newOrderCount(){let seen='';try{seen=localStorage.getItem('neo-shop-orders-seen:'+owner)||''}catch{}return orders.filter(o=>o.environment==='production'&&(!seen||o.created_at>seen)).length}
 const financialStates={...statusNames,partially_refunded:'Reembolso parcial'};
 function reconciliationPanel(){
  return `<details data-shop-reconciliation>
   <summary>Conciliação e auditoria</summary>
   <form data-reconciliation-filter>
    <div class="form-grid">
     ${field('from','Eventos desde','date','','')}
     ${field('to','Eventos até','date','','')}
     ${field('order_id','ID completo do pedido','text','','maxlength="36"')}
     <label>Produto<select name="product_id"><option value="">Todos</option>${data.products.map(p=>`<option value="${e(p.id)}">${e(p.name)}</option>`).join('')}</select></label>
    </div>
    <button class="secondary" type="submit">Consultar auditoria</button>
   </form>
   <p class="sub" role="status" data-reconciliation-status></p>
   <div data-reconciliation-results></div>
   <button class="secondary" type="button" data-reconciliation-next hidden>Eventos anteriores</button>
   <form class="space" data-reconciliation-evidence hidden>
    <h3>Registrar total comprovado do pedido</h3>
    <p class="sub">Cada lançamento substitui o total vigente da mesma categoria no cálculo e preserva o anterior no histórico.</p>
    <div class="form-grid">
     <label>Tipo<select name="kind"><option value="fee">Taxa</option><option value="shipping_cost">Frete próprio</option><option value="tax">Imposto</option><option value="other">Outras despesas</option><option value="refund">Valor devolvido</option></select></label>
     ${field('amount','Total em BRL','text','','required inputmode="decimal" maxlength="16"')}
     ${field('effective_on','Data do comprovante','date','','required')}
     ${field('source_ref','Referência interna do comprovante','text','','required maxlength="160"')}
    </div>
    <button class="secondary" type="submit">Registrar comprovante</button>
   </form>
   <form class="space" data-reconciliation-return hidden>
    <h3>Confirmar devolução física</h3>
    <p class="sub">Use para itens recebidos de volta e aptos à venda. A confirmação soma unidades ao saldo disponível.</p>
    <div class="form-grid">
     ${field('line_position','Posição do item no pedido','number','','required min="1" step="1"')}
     ${field('units','Unidades recebidas','number','','required min="1" step="1"')}
     ${field('source_ref','Referência interna do recebimento','text','','required maxlength="160"')}
    </div>
    <button class="secondary" type="submit">Confirmar recebimento</button>
   </form>
  </details>`;
 }
 const reconciliationNames={order:'Estado do pedido',payment:'Evento de pagamento',financial_evidence:'Comprovante',
  physical_return:'Devolução física',stock_event_missing:'Movimento sem correspondência',
  legacy_refund_release:'Liberação legada sem devolução física comprovada'};
 const evidenceNames={fee:'Taxa',shipping_cost:'Frete próprio',tax:'Imposto',other:'Outras despesas',refund:'Valor devolvido'};
 const stockMovementNames={reserve:'Reserva',release:'Liberação',acquisition:'Aquisição',return:'Devolução física',unclassified:'Variação sem vínculo'};
 function reconciliationResults(result,order){
  return `${order?`<p>Despesas comprovadas: ${e(financialMoney(result.known_expense_cents))} · ${e(result.expense_coverage)}/4 categorias</p>
    <p>Reembolso comprovado: ${e(financialMoney(result.known_refund_cents))} · Resultado líquido estimado: ${e(financialMoney(result.estimated_net_cents))}</p>
    ${result.evidence.length?`<ul>${result.evidence.map(row=>`<li>${e(evidenceNames[row.kind])} · ${e(financialMoney(row.amount_cents))} · ${e(row.effective_on)} · ${e(row.source_ref)}</li>`).join('')}</ul>`:''}`:''}
   <h3>Movimentações recentes do estoque</h3>
   ${result.stock.length?`<ul>${result.stock.map(row=>`<li>${e(row.name)} · ${e(stockMovementNames[row.movement_kind])} · ${e(row.balance_before)} → ${e(row.balance_after)} · ${e(new Date(row.recorded_at).toLocaleString('pt-BR'))}</li>`).join('')}</ul>`:'<p class="sub">Nenhuma movimentação no recorte.</p>'}
   <h3>Eventos de conciliação</h3>
   ${result.events.length?`<ul>${result.events.map(row=>`<li><strong>${e(reconciliationNames[row.event_type]||row.event_type)}</strong>
    · ${e(new Date(row.recorded_at).toLocaleString('pt-BR'))} · pedido ${e(row.order_id)}
    ${row.state.status?' · '+e(financialStates[row.state.status]||row.state.status):''}
    ${row.state.kind?' · '+e(evidenceNames[row.state.kind]||stockMovementNames[row.state.kind]||row.state.kind):''}
    ${row.state.reference?' · '+e(row.state.reference):''}</li>`).join('')}</ul>`:'<p class="sub">Nenhum evento no recorte.</p>'}`;
 }
 const reconciliationPanels=new WeakSet();
 function mountReconciliation(host){
  const token=generation,filter=host.querySelector('[data-reconciliation-filter]');
  const status=host.querySelector('[data-reconciliation-status]'),results=host.querySelector('[data-reconciliation-results]');
  const next=host.querySelector('[data-reconciliation-next]');
  const evidence=host.querySelector('[data-reconciliation-evidence]'),physical=host.querySelector('[data-reconciliation-return]');
  const controls=Array.from(host.querySelectorAll('button'));
  let filters={},cursor,working=false,request;
  const current=()=>host.isConnected&&generation===token;
  function setBusy(value){
   working=value;
   controls.forEach(button=>{button.disabled=value;});
   results.setAttribute('aria-busy',String(value));
  }
  async function read(before){
   if(working||!current())return;
   setBusy(true);results.replaceChildren();next.hidden=true;evidence.hidden=physical.hidden=true;
   status.textContent='Consultando conciliação…';
   try{
    const result=await window.NeoCloud.shopReconciliation('read',{...filters,before_event:before});
    if(!current())return;
    cursor=result.next;next.hidden=!cursor;
    results.innerHTML=reconciliationResults(result,filters.order_id);
    evidence.hidden=physical.hidden=!result.order_found;
    status.textContent=filters.order_id&&!result.order_found?'Pedido não encontrado.':'Conciliação atualizada.';
   }catch(err){
    if(!current())return;
    if(err.code==='42501')host.hidden=true;
    else status.textContent=['PGRST202','42883'].includes(err.code)?'Conciliação indisponível neste ambiente.':'Não foi possível consultar. Confira os filtros.';
   }finally{setBusy(false);}
  }
  filter.addEventListener('submit',event=>{
   event.preventDefault();
   if(working)return;
   filters=Object.fromEntries(new FormData(filter));void read();
  });
  next.addEventListener('click',()=>read(cursor));
  for(const [form,action] of [[evidence,'record_evidence'],[physical,'confirm_return']]){
   form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(working||!current()||!filters.order_id)return;
    const payload={...Object.fromEntries(new FormData(form)),order_id:filters.order_id};
    if(action==='record_evidence'){
     try{payload.amount_cents=C.cents(payload.amount,true);}catch(err){status.textContent=err.message;return;}
     delete payload.amount;
    }
    const signature=JSON.stringify([action,payload]);
    if(!request||request.signature!==signature){
     if(action==='confirm_return'&&!window.confirm('Confirma o recebimento físico destas unidades para revenda?'))return;
     request={signature,key:crypto.randomUUID()};
    }
    setBusy(true);
    status.textContent='Registrando conciliação…';
    try{
     await window.NeoCloud.shopReconciliation(action,{...payload,request_key:request.key});
     if(!current())return;
     request=null;form.reset();setBusy(false);await read();
    }catch(err){
     if(current())status.textContent=err.code?.startsWith('22')?'Dados recusados. Confira o pedido, o comprovante e as unidades.':'Registro não confirmado. Repita os mesmos dados.';
    }finally{setBusy(false);}
   });
  }
  void read();
 }
 document.addEventListener('toggle',event=>{
  const host=event.target;
  if(host.open&&host.matches?.('[data-shop-reconciliation]')&&!reconciliationPanels.has(host)){
   reconciliationPanels.add(host);mountReconciliation(host);
  }
 },true);
 function financialPanel(){
  if(!data?.can_manage)return '';
  const options=(dict)=>Object.entries(dict).map(([value,label])=>`<option value="${e(value)}">${e(label)}</option>`).join('');
  const products=data.products.map(p=>`<option value="${e(p.id)}">${e(p.name)}</option>`).join('');
  const categories=[...new Set(data.products.map(p=>p.category).filter(Boolean))].sort();
  return `<details class="card shop-financial" data-shop-financial>
   <summary>Indicadores financeiros</summary>
   <p class="sub">Período pela criação do pedido, no horário de São Paulo. Valores de vendas reais confirmadas; frete cobrado separado.</p>
   <form data-financial-filters class="space" hidden>
    <div class="form-grid">
     ${field('from','De','date','','required')}
     ${field('to','Até','date','','required')}
     <label>Produto<select name="product_id"><option value="">Todos</option>${products}</select></label>
     <label>Categoria atual<select name="category"><option value="">Todas</option>${categories.map(category=>`<option>${e(category)}</option>`).join('')}</select></label>
     <label>Pagamento<select name="environment"><option value="">Todos</option>${options({production:'Real',test:'Teste'})}</select></label>
     <label>Status<select name="status"><option value="">Todos</option>${options(financialStates)}</select></label>
     <label>Atendimento<select name="fulfillment"><option value="">Todos</option>${options({processing:'A enviar',dispatched:'Enviado',delivered:'Entregue'})}</select></label>
     <label>Detalhar por<select name="group_by">${options({day:'Dia',product:'Produto',category:'Categoria atual'})}</select></label>
    </div>
    <button class="secondary" type="submit">Aplicar filtros</button>
   </form>
   <p class="sub" role="status" data-financial-status></p>
   <button class="secondary" type="button" data-financial-retry hidden>Tentar novamente</button>
   <div data-financial-results></div>
   <div class="inline-actions" data-financial-pages hidden>
    <button class="secondary" type="button" data-financial-prev>Anterior</button>
    <span class="sub" data-financial-page></span>
    <button class="secondary" type="button" data-financial-next>Próxima</button>
   </div>
   ${reconciliationPanel()}
  </details>`;
 }
 function financialMoney(value){
  if(value==null)return 'Indisponível';
  const text=String(value),negative=text.startsWith('-'),digits=text.replace(/^-/,'').padStart(3,'0');
  return `${negative?'−':''}R$ ${digits.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,'.')},${digits.slice(-2)}`;
 }
 function financialResults(result){
  const s=result.sales,stock=result.stock;
  const card=(label,value)=>`<div><dt>${label}</dt><dd>${e(value)}</dd></div>`;
  return `<dl class="shop-financial-totals">
   ${card('Receita bruta',financialMoney(s.gross_cents))}
   ${card('Descontos',financialMoney(s.discount_cents))}
   ${card('Receita comercial',financialMoney(s.commercial_cents))}
   ${card('Frete cobrado',s.shipping_cents==null?'Somente no total sem recorte de produto ou categoria':financialMoney(s.shipping_cents))}
   ${card('Vendas reais no recorte',s.orders)}
   ${card('Unidades vendidas',s.units)}
   ${card('CMV conhecido',financialMoney(s.known_cmv_cents))}
   ${card('Cobertura de custo',`${s.covered_units} de ${s.units} unidades${s.coverage_percent==null?'':' · '+s.coverage_percent.replace('.',',')+'%'}`)}
   ${card('Lucro bruto estimado',financialMoney(s.profit_cents))}
   ${card('Margem bruta',s.margin_percent==null?'Indisponível':String(s.margin_percent).replace('.',',')+'%')}
   ${card('Estoque disponível hoje',stock.units)}
   ${card('Produtos publicados com até 5 unidades',stock.alert_count)}
  </dl>
  ${s.covered_units<s.units?'<p class="sub">Faltam custos históricos. O CMV conhecido cobre apenas as unidades com snapshot.</p>':''}
  <p class="sub">Valores devolvidos, taxas, frete próprio, impostos e lucro líquido indisponíveis. Pedidos devolvidos ou em revisão ficam fora da receita.</p>
  ${stock.alerts.length?`<ul aria-label="Alertas prioritários de estoque">${stock.alerts.map(row=>`<li>${e(row.name)} · ${e(row.stock)} un.</li>`).join('')}</ul>`:''}
  ${result.states.length?`<h3>Pedidos por ambiente e situação</h3><ul>${result.states.map(row=>`<li>${row.environment==='test'?'Teste':'Real'} · ${e(financialStates[row.status]||row.status)} · ${e(row.orders)}</li>`).join('')}</ul>`:''}
  ${result.details.length?`<div class="table-wrap"><table>
    <caption>Vendas reais no detalhamento selecionado</caption>
    <thead><tr><th scope="col">Grupo</th><th scope="col">Receita comercial</th><th scope="col">Vendas</th><th scope="col">Unidades</th></tr></thead>
    <tbody>${result.details.map(row=>`<tr><th scope="row">${e(row.label)}</th><td>${e(financialMoney(row.commercial_cents))}</td><td>${e(row.orders)}</td><td>${e(row.units)}</td></tr>`).join('')}</tbody>
   </table></div>`:'<p class="sub">Nenhuma venda real confirmada neste recorte.</p>'}`;
 }
 const financialPanels=new WeakSet();
 function mountFinancial(host){
  const token=generation,form=host.querySelector('[data-financial-filters]');
  const results=host.querySelector('[data-financial-results]'),status=host.querySelector('[data-financial-status]');
  const retry=host.querySelector('[data-financial-retry]'),pages=host.querySelector('[data-financial-pages]');
  const previous=host.querySelector('[data-financial-prev]'),next=host.querySelector('[data-financial-next]');
  let filters={},page=1,pending=false,ready=false;
  const current=()=>host.isConnected&&generation===token;
  async function read(requestedPage=1){
   if(pending||!current())return;
   pending=true;retry.hidden=true;
   form.querySelector('button').disabled=true;previous.disabled=next.disabled=true;
   results.replaceChildren();pages.hidden=true;
   status.textContent='Consultando indicadores…';
   results.setAttribute('aria-busy','true');
   try{
    const result=await window.NeoCloud.shopFinancial({...filters,page:requestedPage});
    if(!current())return;
    page=result.page;
    if(!ready){
     form.querySelector('[name=from]').value=result.from;
     form.querySelector('[name=to]').value=result.to;
     filters=Object.fromEntries(new FormData(form));
     ready=true;
    }
    form.hidden=false;
    results.innerHTML=financialResults(result);
    pages.hidden=result.detail_pages<2;
    previous.disabled=page<=1;next.disabled=page>=result.detail_pages;
    host.querySelector('[data-financial-page]').textContent=`Página ${page} de ${result.detail_pages}`;
    status.textContent='Indicadores atualizados.';
   }catch(err){
    if(!current())return;
    if(err.code==='42501'){
     host.hidden=true;
     return;
    }
    if(['PGRST202','42883'].includes(err.code)){
     status.textContent='Indicadores financeiros indisponíveis neste ambiente.';
     return;
    }
    status.textContent=err.code?.startsWith('22')?'Confira os filtros. O período pode abranger até 366 dias, sem datas futuras.':'Falha ao consultar indicadores.';
    retry.hidden=false;
   }finally{
    pending=false;form.querySelector('button').disabled=false;results.removeAttribute('aria-busy');
   }
  }
  form.addEventListener('submit',event=>{
   event.preventDefault();
   if(pending)return;
   filters=Object.fromEntries(new FormData(form));
   void read();
  });
  retry.addEventListener('click',()=>read());
  previous.addEventListener('click',()=>read(page-1));
  next.addEventListener('click',()=>read(page+1));
  void read();
 }
 document.addEventListener('toggle',event=>{
  const host=event.target;
  if(host.open&&host.matches?.('[data-shop-financial]')&&!financialPanels.has(host)){
   financialPanels.add(host);mountFinancial(host);
  }
 },true);
 function orderDashboard(operational=true){if(!operational)return financialPanel();const s=orderStats(),card=(id,label,value,extra='')=>`<button type="button" data-shop="order_filter" data-filter="${id}" class="${extra} ${orderFilter===id?'active':''}" aria-pressed="${orderFilter===id}"><small>${label}</small><strong>${value}</strong></button>`;return `<div class="shop-order-environments" role="group" aria-label="Ambiente dos pedidos"><button class="secondary" data-shop="order_environment" data-environment="production" aria-pressed="${orderEnvironment==='production'}">Pedidos reais · ${orders.filter(o=>o.environment==='production').length}</button><button class="secondary" data-shop="order_environment" data-environment="test" aria-pressed="${orderEnvironment==='test'}">Histórico de testes · ${orders.filter(o=>o.environment==='test'&&!o.test_archived).length}</button>${archiveReady()?`<button class="secondary" data-shop="order_environment" data-environment="archived" aria-pressed="${orderEnvironment==='archived'}">Arquivados · ${orders.filter(o=>o.environment==='test'&&o.test_archived).length}</button>`:''}</div>${orderEnvironment==='test'?`<p class="sub">Registros de teste separados dos pedidos reais. Não geram etiquetas de envio.</p>${archiveReady()?button('archive_all_tests','Arquivar todos os testes encerrados','','secondary'):''}`:orderEnvironment==='archived'?`<p class="sub">Registros preservados para auditoria e restauração.</p>${archiveReady()?button('restore_all_tests','Restaurar todos','','secondary'):''}`:''}<div class="shop-order-dashboard">${card('all','Total',s.total)}${card('paid','Pagos',s.paid)}${card('processing','A enviar',s.processing)}${card('dispatched','Enviados',s.dispatched)}${card('delivered','Entregues',s.delivered)}${card('pending','Aguardando pagamento',s.pending)}${s.cancel?card('cancel','Cancelamentos',s.cancel):''}</div>${financialPanel()}`}
 function filteredOrders(manage){if(!manage)return orders;const q=orderSearch.trim().toLocaleLowerCase('pt-BR'),digitsOnly=q.replace(/\D/g,'');return operationalOrders().filter(o=>{const paid=['paid','test_paid','paid_review'].includes(o.status),matches=orderFilter==='all'||orderFilter==='paid'&&paid||orderFilter==='processing'&&paid&&o.fulfillment==='processing'||orderFilter==='dispatched'&&paid&&o.fulfillment==='dispatched'||orderFilter==='delivered'&&paid&&o.fulfillment==='delivered'||orderFilter==='pending'&&['awaiting_payment','pending'].includes(o.status)||orderFilter==='cancel'&&o.cancellation_status==='requested';if(!matches)return false;if(!q)return true;const hay=[o.id,o.id?.slice(0,8),o.customer_email,o.address?.name,o.address?.email,o.address?.phone,o.address?.document_number,o.address?.cpf,o.address?.cnpj,o.address?.postal_code,o.address?.street,o.address?.number,o.address?.district,o.address?.city,o.address?.state,...(o.items||[]).map(i=>i.name)].filter(Boolean).join(' ').toLocaleLowerCase('pt-BR');return hay.includes(q)||(digitsOnly.length>=3&&hay.replace(/\D/g,'').includes(digitsOnly))})}
 const productLinkIcon='<svg class="icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7M14 11a5 5 0 0 0-7.1 0l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/></svg>';
 function productShareURL(id){return 'https://teste.app.neopep.com.br/?produto='+encodeURIComponent(id)+'#loja'}
 function productLinkButton(p){return button('copy_product_link',productLinkIcon,`type="button" data-id="${e(p.id)}" aria-label="Copiar link do produto" title="Copiar link completo do produto"`,'icon-btn')}
 async function copyProductLink(id){
  const url=productShareURL(id);
  try{await navigator.clipboard.writeText(url);window.toast?.('Link do produto copiado!');return;}catch{}
  const field=document.createElement('textarea');field.value=url;field.setAttribute('readonly','');field.style.cssText='position:fixed;top:0;left:0;opacity:0;';document.body.append(field);
  let copied=false;try{field.focus();field.select();field.setSelectionRange(0,url.length);copied=document.execCommand('copy');}catch{}finally{field.remove();}
  if(copied)window.toast?.('Link do produto copiado!');else window.prompt('Copie o link completo do produto:',url);
 }
 const duplicateIcon='<svg class="icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';
 const bulkMounted=new WeakSet();
 function bulkPage(){
  return `${button('back','‹ Voltar')}<section class="card shop-bulk" data-bulk>
   <h2>Gerenciamento em massa</h2>
   <div class="segmented" role="group" aria-label="Campos a alterar">
    <button type="button" data-bulk-mode="prices" aria-pressed="true" class="active">Preços</button>
    <button type="button" data-bulk-mode="stock" aria-pressed="false">Estoque</button>
    <button type="button" data-bulk-mode="both" aria-pressed="false">Ambos</button>
   </div>
   <form class="space" data-bulk-filters>
    <div class="form-grid">
     ${field('query','Nome ou identificador','search','','maxlength="120"')}
     <label>Categoria<select name="category"><option value="">Todas</option></select></label>
     <label>Status<select name="status"><option value="">Todos</option><option value="published">Publicado</option><option value="draft">Rascunho</option><option value="hidden">Oculto para membros</option><option value="restricted">Restrito</option></select></label>
    </div>
    <button type="submit" class="secondary">Buscar</button>
   </form>
   <p role="status" class="sub" data-bulk-status></p>
   <div class="inline-actions">
    <button type="button" class="secondary" data-bulk-action="page">Selecionar página</button>
    <button type="button" class="secondary" data-bulk-action="all">Selecionar todos os resultados</button>
    <button type="button" class="text-btn" data-bulk-action="clear">Limpar seleção</button>
   </div>
   <p class="sub" data-bulk-selection aria-live="polite"></p>
   <div data-bulk-products></div>
   <div class="inline-actions">
    <button type="button" class="secondary" data-bulk-action="prev">Anterior</button>
    <button type="button" class="secondary" data-bulk-action="next">Próxima</button>
    <span class="sub" data-bulk-page></span>
   </div>
   <form class="space" data-bulk-rules>
    <fieldset data-bulk-prices>
     <legend>Operação de preço</legend>
     <label>Método<select name="price_op">
      <option value="">Usar somente campos das linhas</option><option value="set">Definir preço</option>
      <option value="add">Aumentar valor fixo</option><option value="subtract">Reduzir valor fixo</option>
      <option value="percent_add">Aumentar percentual</option><option value="percent_subtract">Reduzir percentual</option>
      <option value="fx">Corrigir por câmbio</option></select></label>
     <div data-bulk-price-value hidden>${field('price','Valor em BRL ou percentual','text','','inputmode="decimal"')}</div>
     <div class="form-grid" data-bulk-fx hidden>${field('old_fx','Câmbio anterior','text','','inputmode="decimal"')}${field('new_fx','Câmbio novo','text','','inputmode="decimal"')}</div>
     <label>Arredondamento<select name="rounding"><option value="cent">Centavo</option><option value="ten">Múltiplo de R$ 0,10</option><option value="whole">Real inteiro</option><option value="99">Final ,99</option></select></label>
    </fieldset>
    <fieldset data-bulk-stock hidden>
     <legend>Operação de estoque</legend>
     <label>Método<select name="stock_op"><option value="">Usar somente campos das linhas</option>
      <option value="set">Definir saldo final</option><option value="add">Acrescentar</option><option value="subtract">Reduzir</option></select></label>
     <div data-bulk-stock-value hidden>${field('quantity','Quantidade inteira','number','','min="0" max="1000000" step="1"')}</div>
    </fieldset>
    <div class="form-grid">
     ${field('reason','Motivo do lote','text','','required maxlength="500"')}
     ${field('reference','Referência de documento ou lote','text','','maxlength="160"')}
    </div>
    <button type="submit" class="primary">Gerar prévia</button>
   </form>
   <div class="space" data-bulk-result></div>
   <details class="space" data-bulk-history><summary>Histórico de lotes</summary><div data-bulk-history-list></div></details>
  </section>`;
 }

 function bulkNumber(value,money=false){
  const number=String(value).trim().replace(',','.');
  if(!/^\d{1,10}(?:\.\d{1,10})?$/.test(number))throw Error('Informe um valor decimal válido, sem separador de milhar.');
  return money?C.cents(number,true):number;
 }
 function mountBulk(host){
  if(!host||bulkMounted.has(host))return;
  bulkMounted.add(host);
  const token=generation,filter=host.querySelector('[data-bulk-filters]');
  const rules=host.querySelector('[data-bulk-rules]'),products=host.querySelector('[data-bulk-products]');
  const summary=host.querySelector('[data-bulk-selection]'),status=host.querySelector('[data-bulk-status]');
  const results=host.querySelector('[data-bulk-result]'),history=host.querySelector('[data-bulk-history]');
  const historyList=host.querySelector('[data-bulk-history-list]');
  let modeName='prices',filters={},page=1,total=0,rows=[],working=false,all=false,result=null,revision=0,historyPage=1;
  const selected=new Set(),excluded=new Set(),overrides=new Map();
  const current=()=>host.isConnected&&token===generation&&mode==='bulk';
  const active=id=>all?!excluded.has(id):selected.has(id);
  const count=()=>all?Math.max(total-excluded.size,0):selected.size;
  const setSelection=(id,checked)=>{
   if(all){if(checked)excluded.delete(id);else excluded.add(id);}
   else if(checked)selected.add(id);else selected.delete(id);
  };
  const stockMode=()=>modeName!=='prices',priceMode=()=>modeName!=='stock';
  function clearPreview(){revision++;result=null;results.replaceChildren();}
  function toggleRuleFields(){
   host.querySelector('[data-bulk-prices]').hidden=!priceMode();
   host.querySelector('[data-bulk-stock]').hidden=!stockMode();
   const op=rules.elements.price_op.value;
   host.querySelector('[data-bulk-price-value]').hidden=!op||op==='fx';
   host.querySelector('[data-bulk-fx]').hidden=op!=='fx';
   host.querySelector('[data-bulk-stock-value]').hidden=!rules.elements.stock_op.value;
  }
  function renderProducts(){
   summary.textContent=`${count()} selecionado(s) de ${total} resultado(s).${all?' Seleção inclui resultados de outras páginas.':''}`;
   host.querySelector('[data-bulk-page]').textContent=`Página ${page} de ${Math.max(1,Math.ceil(total/20))}`;
   host.querySelector('[data-bulk-action=prev]').disabled=page===1;
   host.querySelector('[data-bulk-action=next]').disabled=page*20>=total;
   products.innerHTML=rows.length?`<table class="shop-bulk-table"><thead><tr><th scope="col">Selecionar</th><th scope="col">Produto</th><th scope="col">Dados atuais</th><th scope="col">Proposta por linha</th></tr></thead><tbody>${rows.map(p=>{
    const line=overrides.get(p.id)||{};
    return `<tr data-bulk-id="${e(p.id)}"><td><input type="checkbox" aria-label="Selecionar ${e(p.name)}" data-bulk-select ${active(p.id)?'checked':''}></td>
     <td><div class="shop-bulk-product"><img width="40" height="40" alt="" data-bulk-photo hidden><div><strong>${e(p.name)}</strong><small>${e(p.category)} · ${e(p.id)}</small></div></div></td>
     <td>${C.money(p.price_cents)} · ${e(p.stock)} un.<br><small>${p.active?'Publicado':'Rascunho'} · ${p.visibility==='public'?'Público':p.visibility==='allowlist'?'Lista de permitidos':'Lista de bloqueados'}</small></td>
     <td>${priceMode()?`<label>Novo preço<input data-bulk-override="price_cents" inputmode="decimal" value="${e(line.price_cents||'')}"></label>`:''}
       ${stockMode()?`<label>Novo estoque<input data-bulk-override="stock" type="number" min="0" max="1000000" step="1" value="${e(line.stock||'')}"></label>`:''}</td></tr>`;
   }).join('')}</tbody></table>`:'<p class="sub">Nenhum produto no recorte.</p>';
   if(window.NeoCloud.shopPhotoURL)for(const [index,p] of rows.entries()){
    const image=products.querySelectorAll('[data-bulk-photo]')[index];
    if(p.photo_path)void window.NeoCloud.shopPhotoURL(p.photo_path).then(src=>{
     if(current()&&image.isConnected&&src){image.src=src;image.hidden=false;}
    }).catch(()=>{});
   }
  }
  function renderResult(response){
   result=response;
   const labels={preview:'Prévia pronta para confirmação',invalid:'Prévia com erros. Nenhum item aplicado.',conflict:'Conflito. Nenhum item aplicado.',applied:'Lote aplicado',reversed:'Lote revertido',history:'Detalhes do lote'};
   const priceOnly=response.rows.every(row=>row.stock===row.next_stock);
   const changed=response.rows.filter(row=>!row.error&&(row.price_cents!==row.next_price_cents||row.stock!==row.next_stock)).length;
   results.innerHTML=`<h3>${e(labels[response.status])}</h3><p>${response.rows.length} item(ns) · ${changed} com alteração proposta</p>
    ${response.audit?`<p class="sub">Motivo: ${e(response.audit.reason)} · Referência: ${e(response.audit.reference||'Não informada')} · Administrador: ${e(response.audit.actor_id)} · ${e(new Date(response.audit.applied_at).toLocaleString('pt-BR'))}</p>`:''}
    <div class="shop-bulk-result-list"><ul>${response.rows.map(row=>`<li><strong>${e(row.name||row.id)}</strong> · ${row.error?e(row.error):
     `${C.money(row.price_cents)} → ${C.money(row.next_price_cents)} (${e(row.price_percent)}%) · ${e(row.stock)} → ${e(row.next_stock)} un.`}</li>`).join('')}</ul></div>
    <div class="inline-actions">
     ${response.status==='preview'?'<button type="button" class="primary" data-bulk-action="apply">Confirmar lote</button>':''}
     ${response.status==='applied'&&priceOnly&&response.canUndo!==false?'<button type="button" class="secondary" data-bulk-action="undo">Desfazer preços</button>':''}
     <button type="button" class="secondary" data-bulk-action="export">Exportar resultado</button>
    </div>`;
  }
  async function run(action,handler){
   if(working||!current())return;
   working=true;host.setAttribute('aria-busy','true');status.textContent=action;
   try{await handler();}
   catch(err){
    if(current())status.textContent=err.code==='42501'?'Acesso administrativo necessário.':
      err.code==='PGRST202'?'Gerenciamento em massa indisponível neste ambiente.':
      err.code==='40001'?'Produtos ou prévia mudaram. Consulte novamente.':
      err.message==='shop_bulk_selection_limit'?'Selecione de 1 a 1.000 produtos por lote.':
      err.message==='shop_bulk_no_changes'?'Defina pelo menos uma alteração de preço ou estoque.':
      err.message==='shop_bulk_undo_unavailable'?'A reversão de estoque exige conciliação separada.':err.message;
   }finally{working=false;host.removeAttribute('aria-busy');}
  }
  const call=(action,payload)=>window.NeoCloud.shopBulk(action,payload);
  async function list(wanted){
   const response=await call('list',{filters,page:wanted});
   if(!current())return;
   page=response.page;total=response.total;rows=response.rows;
   filter.elements.category.innerHTML='<option value="">Todas</option>'+response.categories.map(c=>`<option>${e(c)}</option>`).join('');
   filter.elements.category.value=filters.category||'';
   status.textContent='';
   renderProducts();
  }
  async function loadHistory(){
   const batches=await call('history',{page:historyPage});
   if(!current())return;
   historyList.innerHTML=`<ul>${batches.map(batch=>`<li><button type="button" class="text-btn" data-bulk-action="details" data-batch-id="${e(batch.id)}">${e(batch.reason)} · ${e(batch.item_count)} itens · ${e(new Date(batch.applied_at).toLocaleString('pt-BR'))} ${batch.reversed_at?'· Revertido':''}</button></li>`).join('')}</ul>
    ${historyPage>1?'<button type="button" class="secondary" data-bulk-action="history-prev">Histórico anterior</button>':''}
    ${batches.length===20?'<button type="button" class="secondary" data-bulk-action="history-next">Mais lotes</button>':''}`;
   status.textContent='';
  }
  function resetSelection(){all=false;selected.clear();excluded.clear();overrides.clear();clearPreview();}
  function absoluteOverrides(){
   return Object.fromEntries([...overrides].filter(([id])=>active(id)).map(([id,line])=>[id,{
    ...(priceMode()&&line.price_cents?{price_cents:bulkNumber(line.price_cents,true)}:{}),
    ...(stockMode()&&line.stock?{stock:line.stock}:{})
   }]));
  }
  filter.addEventListener('submit',event=>{
   event.preventDefault();if(working)return;
   filters=Object.fromEntries(new FormData(filter));resetSelection();
   void run('Consultando produtos…',()=>list(1));
  });
  rules.addEventListener('input',()=>{clearPreview();toggleRuleFields();});
  rules.addEventListener('submit',event=>{
   event.preventDefault();
   const version=revision;
   void run('Calculando prévia…',async()=>{
    const values=Object.fromEntries(new FormData(rules));
    const priceOp=values.price_op;
    const price=priceMode()&&priceOp?{
     operation:priceOp,rounding:values.rounding,
     ...(priceOp==='fx'?{previous_fx:bulkNumber(values.old_fx),next_fx:bulkNumber(values.new_fx)}:
       {value:bulkNumber(values.price,!priceOp.startsWith('percent_'))})
    }:undefined;
    const stock=stockMode()&&values.stock_op?{operation:values.stock_op,value:values.quantity}:undefined;
    const response=await call('preview',{mode:modeName,filters,price,stock,
     reason:values.reason,reference:values.reference,overrides:absoluteOverrides(),
     selection:all?{kind:'all',excluded:[...excluded],count:count()}:{kind:'explicit',ids:[...selected]}});
    if(current()&&version===revision){renderResult(response);status.textContent='';}
   });
  });
  products.addEventListener('input',event=>{
   const input=event.target,id=input.closest('[data-bulk-id]')?.dataset.bulkId;
   if(!id)return;
   clearPreview();
   if(input.hasAttribute('data-bulk-select'))setSelection(id,input.checked);
   if(input.dataset.bulkOverride){
    const line=overrides.get(id)||{};
    line[input.dataset.bulkOverride]=input.value;overrides.set(id,line);setSelection(id,true);
    input.closest('tr').querySelector('[data-bulk-select]').checked=true;
   }
   summary.textContent=`${count()} selecionado(s) de ${total} resultado(s).${all?' Seleção inclui outras páginas.':''}`;
  });
  history.addEventListener('toggle',()=>{if(history.open)void run('Consultando histórico…',loadHistory);});
  host.addEventListener('click',event=>{
   const control=event.target.closest('[data-bulk-action],[data-bulk-mode]');
   if(!control||working)return;
   if(control.dataset.bulkMode){
    modeName=control.dataset.bulkMode;clearPreview();toggleRuleFields();
    for(const tab of host.querySelectorAll('[data-bulk-mode]')){
     const chosen=tab===control;tab.classList.toggle('active',chosen);tab.setAttribute('aria-pressed',String(chosen));
    }
    renderProducts();return;
   }
   const action=control.dataset.bulkAction;
   if(action==='page'){for(const row of rows)setSelection(row.id,true);clearPreview();renderProducts();}
   if(action==='all'&&total&&window.confirm(`Selecionar os ${total} resultados, incluindo páginas que não estão na tela?`)){
    all=true;selected.clear();excluded.clear();clearPreview();renderProducts();
   }
   if(action==='clear'){resetSelection();renderProducts();}
   if(action==='prev'||action==='next')void run('Consultando produtos…',()=>list(page+(action==='next'?1:-1)));
   if(action==='history-prev'||action==='history-next'){
    historyPage+=action==='history-next'?1:-1;void run('Consultando histórico…',loadHistory);
   }
   if(action==='details')void run('Consultando lote…',async()=>{
    const batch=await call('get',{id:control.dataset.batchId});
    if(current()){
     renderResult({id:batch.id,rows:batch.lines,status:batch.reversed_at?'reversed':'applied',canUndo:batch.actor_id===owner,audit:batch});
     status.textContent='';
    }
   });
   if((action==='apply'||action==='undo')&&result?.id){
    const batch=result;
    if(!window.confirm(action==='apply'?`Aplicar este lote a ${batch.rows.length} produto(s)?`:'Reverter os preços deste lote se os produtos continuarem na mesma revisão?'))return;
    void run('Executando lote…',async()=>{
     const response=await call(action,{id:batch.id});
     if(!current())return;
     if(response.status==='applied'||response.status==='reversed'){
      homeLast=lastLoad=0;visibilityDirty=true;homeRequest++;homeBusy=false;homeProducts=[];paintHome();
      await list(page);
      if(!current())return;
      if(history.open)await loadHistory();
     }
     if(current()){renderResult(response);status.textContent='';}
    });
   }
   if(action==='export'&&result){
    const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download='lote-loja.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
   }
  });
  toggleRuleFields();
  void run('Consultando produtos…',()=>list(1));
 }
 function inventoryBackupAllowed(){return Boolean(owner&&data?.can_manage&&window.NeoCloud?.admin===true&&window.NeoCloud?.user?.id===owner);}
 function inventoryBackupControls(){return inventoryBackupAllowed()?'<details class="card space shop-backup-fold"><summary>Backup privado de produtos</summary><section class="shop-backup-fold-body"><p class="sub">Carregue um backup V2 válido e selecione os materiais elegíveis. Não há vinculação a um arquivo específico. Cadastros importados permanecem inativos.</p><div class="shop-admin-actions">'+button('inventory_backup','Exportar backup completo','type="button"','secondary')+'<button class="secondary" type="button" data-inventory-preview-open>Importar produtos (JSON)</button><button class="secondary" type="button" data-private-drafts-open>Rascunhos privados</button><button class="secondary" type="button" data-documentary-archive-open>Consultar arquivos importados</button><input type="file" accept=".json,application/json" data-inventory-backup-file hidden></div><p role="status" data-inventory-backup-status></p><div data-inventory-review-results></div><div data-private-catalog-drafts aria-live="polite"></div><div data-documentary-archive-results aria-live="polite"></div></section></details>':'';}
 async function exportInventoryBackup(){
  if(!inventoryBackupAllowed()||mode!=='manage')throw Error('Autorização administrativa obrigatória.');
  const token=generation,cloud=window.NeoCloud;
  const current=()=>token===generation&&inventoryBackupAllowed()&&mode==='manage'&&window.NeoCloud===cloud;
  const notify=message=>{if(current()){const status=document.querySelector('[data-inventory-backup-status]');if(status)status.textContent=message;}};
  if(typeof cloud.shopCatalogBackup!=='function'||typeof cloud.shopBackupPhoto!=='function')throw Error('Backup completo ainda indisponível.');
  notify('Preparando backup privado…');
  const snapshot=await C.createCatalogArchive(()=>cloud.shopCatalogBackup(),path=>cloud.shopBackupPhoto(path),current,(done,total)=>notify('Imagens: '+done+' de '+total));
  if(!current())throw Error('A conta mudou. Backup cancelado.');
  const blob=new Blob([JSON.stringify(snapshot)],{type:'application/json'});
  if(blob.size>C.archiveMaxBytes)throw Error('Backup acima do limite de 150 MiB.');
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  try{link.href=url;link.download='neopep-backup-privado-v2-'+new Date().toISOString().slice(0,10)+'.json';link.click();notify('Backup completo exportado.');}
  finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
 }
 async function reviewInventoryEligibility(event){
  const input=event.target;
  if(!input.matches('[data-inventory-backup-review]'))return;
  const file=input.files?.[0];input.value='';
  if(!file||busy||!inventoryBackupAllowed()||mode!=='manage')return;
  const token=generation,cloud=window.NeoCloud;
  const host=input.closest('section');
  const current=()=>token===generation&&inventoryBackupAllowed()&&mode==='manage'&&window.NeoCloud===cloud&&host?.isConnected;
  const notify=message=>{if(current()){const node=host.querySelector('[data-inventory-backup-status]');if(node)node.textContent=message;}};
  const target=host?.querySelector('[data-inventory-review-results]');
  if(!target||!current())return;
  target.replaceChildren();busy=true;input.disabled=true;
  try{
   if(file.size>C.archiveMaxBytes)throw Error('Arquivo acima do limite de 150 MiB.');
   notify('Verificando arquivo e categorias…');
   const result=await C.reviewCatalogEligibility(await file.text(),current);
   if(!current())return;
   const c=result.counts;
   notify('Triagem local: '+c.pendingReview+' aguardando revisão de conteúdo, '+c.incomplete+' sem descrição, '+c.outsideScope+' fora das categorias informadas. Nenhum item foi aprovado automaticamente.');
   const summary=document.createElement('p');summary.className='sub';summary.textContent='A categoria não certifica o conteúdo. A revisão não autoriza importação ou publicação.';target.append(summary);
   const list=document.createElement('div');list.className='space';target.append(list);
   const labels={outsideScope:'Categoria fora do escopo',incomplete:'Descrição ausente',pendingReview:'Conteúdo a revisar'};
   for(const row of result.items.slice(0,100)){
    const details=document.createElement('details');const title=document.createElement('summary');title.textContent=row.name+' — '+labels[row.state];details.append(title);
    const category=document.createElement('p');category.textContent='Categoria: '+row.category;details.append(category);
    const description=document.createElement('p');description.textContent=row.description||'Sem descrição';details.append(description);
    list.append(details);
   }
   if(result.items.length>100){const note=document.createElement('p');note.textContent='Exibidos os primeiros 100 itens. A contagem considera todos os registros.';target.append(note);}
  }catch(err){if(current()){target.replaceChildren();notify(err.message||'Não foi possível revisar o arquivo.');}}
  finally{if(token===generation){busy=false;input.disabled=false;}}
 }
 async function auditInventoryBackup(event){
  const input=event.target;
  if(!input.matches('[data-inventory-backup-audit]'))return;
  const file=input.files?.[0];input.value='';
  if(!file||busy||!inventoryBackupAllowed()||mode!=='manage')return;
  const token=generation,cloud=window.NeoCloud;
  const current=()=>token===generation&&inventoryBackupAllowed()&&mode==='manage'&&cloud===window.NeoCloud;
  const notify=message=>{if(current()){const status=document.querySelector('[data-inventory-backup-status]');if(status)status.textContent=message;}};
  busy=true;input.disabled=true;
  try{
   if(file.size>C.archiveMaxBytes)throw Error('Arquivo acima do limite de 150 MiB.');
   notify('Conferindo a integridade e as diferenças do backup…');
   const result=await C.auditCatalogRecovery(await file.text(),()=>cloud.shopCatalogBackup(),current);
   const labels={products:'Produtos',visibilityRules:'Regras de visibilidade',visibilityMembers:'Listas de membros',promotions:'Promoções',acquisitions:'Aquisições',costs:'Custos',fxRates:'Cotações',imageReferences:'Referências de imagens'};
   const lines=Object.entries(labels).map(([key,label])=>{const c=result.comparison[key];return label+': '+c.missing+' ausente(s), '+c.different+' diferente(s), '+c.unchanged+' igual(is), '+c.liveOnly+' apenas no catálogo atual.';});
   notify('Conferência concluída. '+lines.join(' ')+' Modo de descontos: '+(result.comparison.discountModeChanged?'diferente.':'igual.')+' As imagens do backup foram verificadas por hash; os arquivos atuais foram comparados apenas pelo manifesto. Nenhum produto foi importado ou alterado.');
  }catch(err){notify(err.message||'Não foi possível conferir as diferenças.');}
  finally{if(token===generation){busy=false;input.disabled=false;}}
 }
 async function showDocumentaryArchive(button){
  const output=button.closest('section')?.querySelector('[data-documentary-archive-results]');
  const cloud=window.NeoCloud,account=cloud?.user?.id,token=generation;
  const current=()=>inventoryBackupAllowed()&&mode==='manage'&&generation===token&&cloud===window.NeoCloud&&account===cloud.user?.id&&button.isConnected;
  if(!output||!current()||button.disabled)return;
  const append=(parent,tag,value)=>{const node=document.createElement(tag);node.textContent=value;parent.append(node);return node;};
  button.disabled=true;output.textContent='Consultando arquivos documentais…';
  try{
   const archives=await cloud.privateDocumentaryBackup('list');if(!current())return;
   if(!Array.isArray(archives))throw Error('invalid');
   output.replaceChildren();append(output,'p','Arquivo documental privado — somente consulta, sem integração com vendas.');
   if(!archives.length)append(output,'p','Nenhum arquivo documental salvo.');
   for(const archive of archives){
    const details=append(output,'details','');append(details,'summary',new Date(archive.created_at).toLocaleString('pt-BR')+' · '+archive.record_count+' registros');
    const read=append(details,'button','Ler arquivo documental');read.type='button';read.className='secondary';
    const result=append(details,'div','');
    read.addEventListener('click',async()=>{
     if(!current()||read.disabled||!read.isConnected)return;read.disabled=true;
     try{
      const saved=await cloud.privateDocumentaryBackup('read',null,null,archive.id);
      if(!current()||!read.isConnected)return;
      if(!Array.isArray(saved?.records))throw Error('invalid');
      result.replaceChildren();
      for(const row of saved.records){
       const entry=append(result,'details','');append(entry,'summary',row.name);
       append(entry,'p',row.id+' · '+row.category);append(entry,'p',row.description||'Sem descrição');
      }
     }catch{if(current())result.textContent='Arquivo indisponível.';}
     finally{if(current())read.disabled=false;}
    });
   }
  }catch{if(current())output.textContent='Não foi possível consultar os arquivos documentais.';}
  finally{if(current())button.disabled=false;}
 }
 async function showPrivateCatalogDrafts(button){
  const panel=button.closest('section'),output=panel?.querySelector('[data-private-catalog-drafts]');
  const cloud=window.NeoCloud,account=cloud?.user?.id,token=generation;
  const current=()=>inventoryBackupAllowed()&&mode==='manage'&&generation===token&&
   cloud===window.NeoCloud&&account===cloud.user?.id&&button.isConnected;
  if(!output||!current()||typeof cloud.privateCatalogDrafts!=='function')return;
  button.disabled=true;output.textContent='Consultando rascunhos privados…';
  try{
   const rows=await cloud.privateCatalogDrafts();
   if(!current())return;
   output.replaceChildren();
   output.textContent=rows.length?'Rascunhos privados recentes':'Nenhum rascunho privado registrado.';
   if(!rows.length)return;
   const list=document.createElement('ul');
   for(const row of rows){
    const item=document.createElement('li');
    item.textContent=row.name+' · '+row.category+' · '+row.product_id;
    list.append(item);
   }
   output.append(list);
   if(typeof cloud.catalogImportSelection!=='function'||typeof cloud.promoteCatalogDraft!=='function')return;
   const candidates=await cloud.catalogImportSelection().catch(()=>null);
   if(!current()||!candidates?.length)return;
   const heading=document.createElement('h4');
   heading.textContent='Selecionar produtos para importar na loja';
   const form=document.createElement('div');
   const selection=candidates.map(row=>{
    const label=document.createElement('label');
    const checkbox=document.createElement('input');
    const line=document.createElement('p');
    const feedback=document.createElement('span');
    checkbox.type='checkbox';
    label.append(checkbox,' '+row.name+' · '+C.money(row.price_cents)+' · '+row.image_count+' imagens no arquivo privado');
    feedback.setAttribute('role','status');
    line.append(label,' ',feedback);form.append(line);
    if(row.image_count>0&&typeof cloud.catalogImportImagePreview==='function'){
     const preview=document.createElement('button');
     preview.type='button';preview.className='secondary';preview.textContent='Ver imagens';
     const gallery=document.createElement('div');
     form.append(preview,gallery);
     preview.addEventListener('click',async()=>{
      if(!current()||!preview.isConnected||preview.disabled)return;
      if(gallery.childNodes.length){gallery.replaceChildren();return;}
      preview.disabled=true;
      try{
       const images=await cloud.catalogImportImagePreview(row.product_id);
       if(!current()||!preview.isConnected)return;
       if(!Array.isArray(images)||images.length>6)throw Error('Galeria inválida.');
       for(const [index,value] of images.entries()){
        if(typeof value!=='string'||value.length>262144||!/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value))continue;
        const image=document.createElement('img');
        image.src='data:image/jpeg;base64,'+value;
        image.alt='Imagem '+(index+1)+' de '+row.name;
        image.width=120;image.loading='lazy';gallery.append(image);
       }
       if(!gallery.childNodes.length)feedback.textContent='Nenhuma imagem disponível.';
      }catch(error){if(current()&&preview.isConnected)feedback.textContent=error.message||'Imagens indisponíveis.';}
      finally{if(current()&&preview.isConnected)preview.disabled=false;}
     });
    }
    return {row,checkbox,feedback};
   });
   const submit=document.createElement('button');
   submit.type='button';submit.className='primary';submit.textContent='Importar selecionados como inativos';
   const summary=document.createElement('p');
   summary.setAttribute('role','status');
   summary.textContent='Os cadastros entram com estoque zero e as imagens JPEG autorizadas.';
   output.append(heading,form,submit,summary);
   submit.addEventListener('click',async()=>{
    if(!current()||!submit.isConnected||submit.disabled)return;
    const selected=selection.filter(item=>item.checkbox.checked&&!item.checkbox.disabled);
    if(!selected.length){summary.textContent='Selecione pelo menos um produto.';return;}
    submit.disabled=true;
    let imported=0,skipped=0,failed=0;
    try{
     for(const item of selected){
      if(!current()||!submit.isConnected)return;
      try{
       const result=await cloud.promoteCatalogDraft(item.row.product_id);
       if(!current()||!submit.isConnected)return;
       if(result?.status==='imported'){imported++;item.feedback.textContent='Importado.';}
       else if(result?.status==='skipped'){skipped++;item.feedback.textContent='Cadastro preservado.';}
       else throw Error('Importação não confirmada.');
       item.checkbox.checked=false;item.checkbox.disabled=true;
      }catch(error){
       if(!current()||!submit.isConnected)return;
       failed++;item.feedback.textContent=error.message||'Importação indisponível.';
      }
     }
     summary.textContent=imported+' importados · '+skipped+' ignorados · '+failed+' erros.';
    }finally{if(current()&&submit.isConnected)submit.disabled=false;}
   });
  }catch{
   if(current())output.textContent='Rascunhos privados indisponíveis.';
  }finally{if(current())button.disabled=false;}
 }
 function reviewedImportControls(parent,cloud,fingerprint,rows,current,backupRows,complements){
  const panel=document.createElement('section');
  const check=document.createElement('button');
  const status=document.createElement('p');
  const choices=document.createElement('div');
  status.setAttribute('role','status');
  check.type='button';check.className='secondary';check.textContent='Consultar importação revisada';
  panel.append(check,status,choices);parent.append(panel);
  const labels={new:'Novo autorizado',existing:'Existente',changed:'Existente com diferenças',
   draft:'Rascunho privado existente',blocked:'Autorização individual pendente',imported:'Importado como rascunho privado'};
  function render(preview,allowSelection=true){
   choices.replaceChildren();
   const names=new Map(rows.map(row=>[row.id,row.name]));
   const selections=[];
   for(const row of preview.rows){
    const line=document.createElement('label');
    line.className='block';
    if(allowSelection&&row.state==='new'){
     const option=document.createElement('input');
     option.type='checkbox';option.value=row.id;
     selections.push(option);
     line.append(option,' ');
    }
    line.append(names.get(row.id)+' · '+labels[row.state]);
    const entry=document.createElement('p');entry.append(line);choices.append(entry);
    if(['draft','imported'].includes(row.state)&&typeof cloud.recoverCatalogComplement==='function'){
     const original=backupRows.find(item=>item.id===row.id);
     if(!original)continue;
     const restore=document.createElement('button');
     restore.type='button';restore.className='secondary';
     restore.textContent='Recuperar preço e estoque no rascunho';
     entry.append(' ',restore);
     const extra=complements?.get(row.id);
     const images=extra?.images.map(image=>image?.mime==='image/jpeg'&&image.base64.length<=262144?image.base64:null);
     const extended=document.createElement('input');
     extended.type='checkbox';
     if(extra&&images.length<=6&&images.every(Boolean)){
      const option=document.createElement('label');
      option.append(extended,' Incluir nome de pagamento e imagens JPEG autorizadas');
      entry.append(option);
     }
     if(typeof cloud.manageCatalogComplement==='function'){
      const evidence=document.createElement('input');
      evidence.type='text';evidence.maxLength=36;evidence.placeholder='ID da evidência verificada';
      evidence.setAttribute('aria-label','ID da evidência verificada');
      entry.append(evidence);
      for(const enable of [true,false]){
       const manage=document.createElement('button');
       manage.type='button';manage.className='secondary';
       manage.textContent=enable?'Autorizar complementos':'Revogar autorização';
       entry.append(manage);
       manage.addEventListener('click',async()=>{
        if(!current()||!manage.isConnected||manage.disabled)return;
        const id=evidence.value.trim();
        if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)){
         status.textContent='Informe o identificador da evidência verificada.';return;
        }
        manage.disabled=true;
        try{
         const updated=await cloud.manageCatalogComplement(row.id,id,enable);
         if(current()&&manage.isConnected)status.textContent=updated?'Autorização atualizada.':'Nenhuma autorização foi alterada.';
        }catch{
         if(current()&&manage.isConnected)status.textContent='Não foi possível atualizar a autorização. Confira a designação e a evidência.';
        }finally{if(current()&&manage.isConnected)manage.disabled=false;}
       });
      }
     }
     restore.addEventListener('click',async()=>{
      if(!current()||!restore.isConnected||restore.disabled)return;
      restore.disabled=true;
      try{
       const source=await fingerprint();
       if(!current()||!restore.isConnected)return;
       const saved=await cloud.recoverCatalogComplement(row.id,source,{
        price_cents:original.price_cents,stock:original.stock,
        ...(extended.checked?{payment_name:extra.paymentName,images}:{})
       });
       if(current()&&restore.isConnected)status.textContent=saved?'Valores gravados no rascunho privado.':'Esses valores já estão no rascunho privado.';
      }catch{
       if(current()&&restore.isConnected)status.textContent='Recuperação indisponível. Confira o parecer e a autorização dos valores.';
      }finally{if(current()&&restore.isConnected)restore.disabled=false;}
     });
    }
   }
   if(!selections.length)return;
   const all=document.createElement('button'),save=document.createElement('button');
   all.type=save.type='button';all.className=save.className='secondary';
   all.textContent='Selecionar todos os autorizados';save.textContent='Importar seleção como rascunho privado';
   choices.prepend(all);choices.append(save);
   all.addEventListener('click',()=>{for(const item of selections)item.checked=true;});
   save.addEventListener('click',async()=>{
    if(!current()||!save.isConnected||save.disabled)return;
    const selected=selections.filter(item=>item.checked).map(item=>item.value);
    if(!selected.length){status.textContent='Selecione pelo menos um produto.';return;}
    save.disabled=true;check.disabled=true;
    try{
     const source=await fingerprint();
     if(!current()||!save.isConnected)return;
     const applied=await cloud.privateCatalogImport(source,rows,preview,selected);
     if(!current()||!save.isConnected)return;
     const refreshed=await cloud.privateCatalogImport(source,rows);
     if(!current()||!save.isConnected)return;
     const imported=new Set(applied.rows.filter(row=>row.state==='imported').map(row=>row.id));
     render({...refreshed,rows:refreshed.rows.map(row=>imported.has(row.id)&&row.state==='draft'?{...row,state:'imported'}:row)});
     status.textContent=imported.size+' rascunhos privados gravados.';
     const drafts=parent.closest('section')?.querySelector('[data-private-drafts-open]');
     if(drafts)void showPrivateCatalogDrafts(drafts);
    }catch{
     if(current()&&save.isConnected)status.textContent='Consulte novamente para confirmar o resultado e a autorização vigente.';
    }finally{if(current()&&check.isConnected)check.disabled=false;}
   });
  }
  check.addEventListener('click',async()=>{
   if(!current()||!check.isConnected||check.disabled)return;
   check.disabled=true;choices.replaceChildren();status.textContent='Consultando comprovante e parecer…';
   try{
    const source=await fingerprint();
    if(!current()||!check.isConnected)return;
    const preview=await cloud.privateCatalogImport(source,rows);
    if(current()&&check.isConnected){render(preview);status.textContent='Confira os rascunhos e as autorizações individuais.';}
   }catch{
    if(current()&&check.isConnected)status.textContent='Importação indisponível ou sem comprovante e parecer correspondentes.';
   }finally{if(current()&&check.isConnected)check.disabled=false;}
  });
 }
 const educationalImportManifest=Object.freeze({"aaecf7d0-ba9a-45bd-bfe9-b1e661508dd3":{"digest":"820d0a96749f7e829df5a90aa331f3fbc172e7286a97a6a7ddd894826a92d0e1","cover":"ee574f1a6158b2a0098918167a0523a114e0dc6ce97244839ef51a4ce5f4b2cb"},"37f2ea8a-770b-4214-804f-b4a4dcad5396":{"digest":"9154a556901fa261973ee0bd4357259d687ec419ad1febe150b46295029e45ea","cover":"3a3007bc854b51fae3ed7ac144c4ddc0c5c7e9159735d0e02c1f6e373a3b7def"},"442ee04c-7263-4338-970e-163c33a12885":{"digest":"1eaa6e51cc039ae72c9ed2af0d86be57ea978fbd60fc3bc7fa19e0baf1e6b6e7","cover":"d32403890e68679911ca99d93d03264b41015d7ff7f098f9624423ca734a5aac"},"3039a05d-1f9d-4b0b-9618-c455b1a8808a":{"digest":"432c76844f05715f8eb2f0b7c2df4231159999c55cf5e01640898a5cddf41412","cover":"8513a631419584b351e4e71a00c56a4b44691501d391d559f2f83cf45739a839"},"f6fc7c29-7a5b-4939-9866-36c0a3064366":{"digest":"96f7a6e8ad926524a18cdc8eb77200e9ca7b5454d4f000ca0abbb78c53cb8f57","cover":"3f92977ee0950951e1c770d13b6640f1acd1e00ba16fc47b55b27eca49eed744"},"923680ac-c9af-4f7b-9999-495996faf188":{"digest":"677bec6a510fda7f370417d9ef6d12045b2b0afef864cf30f597fe419ad2ce2f","cover":"ae58bbb0b60438d4d5e1fb22947c4576436349ad4024cee368d95f0da67dde97"},"ccb0b1eb-7a57-4d32-95d6-24af50a055d4":{"digest":"375e602a3ce5e6098585ee2ab4e8812e1575590afbbda3caab62575c56422d89","cover":"301699c306d9f6bc660ec94775c7783a7889b6a887d8bf98b33235152da8dd76"},"6d242267-d793-4014-bc6c-547d545b8a06":{"digest":"05c241ade99a9c732d2276d6203e1f904ac915145d279b19a53dea8c7c14236f","cover":"060bd474d54e5dfef4ff2b33b1f83c286ba920a32c90a437b60ed432697dcfa8"},"8545a270-7ad8-4485-bbb4-5cc984952ba2":{"digest":"f7069f7a05a04e7961eb8531c33bc8d1d2032c815d985c04e410de234d8abb5c","cover":"c0bb5ab046f9b67e0f03fffb2bab2bd6d6dbfd700012be4c182a465b11a8f5d5"}});
 async function educationalImportEligible(row,image){
  if(!row||!Object.hasOwn(educationalImportManifest,row.id))return false;
  const approved=educationalImportManifest[row.id];
  if(row.active!==false||row.stock!==0||typeof row.featured!=='boolean'||!image||image.mime!=='image/png'||image.sha256!==approved.cover)return false;
  const fields=[row.id,row.name,row.category,row.description,row.payment_name,row.featured];
  if(fields.slice(0,5).some(v=>typeof v!=='string'))return false;
  const canonical='['+fields.map(v=>JSON.stringify(v)).join(', ')+']';
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical))),b=>b.toString(16).padStart(2,'0')).join('');
  return digest===approved.digest;
 }
 async function previewInventoryImport(event){
  const input=event.target;if(!input.matches('[data-inventory-backup-file]'))return;
  const file=input.files?.[0];input.value='';
  if(!file||busy||!inventoryBackupAllowed()||mode!=='manage')return;
  const token=generation,cloud=window.NeoCloud,account=cloud.user?.id,host=input.closest('section');
  const current=()=>!!account&&token===generation&&inventoryBackupAllowed()&&mode==='manage'&&cloud===window.NeoCloud&&cloud.user?.id===account&&host?.isConnected;
  const status=host?.querySelector('[data-inventory-backup-status]'),output=host?.querySelector('[data-inventory-review-results]'),trigger=host?.querySelector('[data-inventory-preview-open]');
  if(!current()||!status||!output||!trigger)return;
  const append=(parent,tag,value='')=>{const node=document.createElement(tag);node.textContent=value;parent.append(node);return node;};
  busy=true;trigger.disabled=input.disabled=true;output.replaceChildren();status.textContent='Validando o backup…';
  try{
   if(file.size>C.archiveMaxBytes)throw Error('Arquivo acima do limite de 150 MiB.');
   const bytes=await file.arrayBuffer();if(!current())return;
   const source=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
   if(!current())return;
   const text=new TextDecoder().decode(bytes);
   const checked=await C.inspectCatalogArchive(text);if(!current())return;
   if(!checked.complete)throw Error('Selecione um backup completo V2.');
   const value=JSON.parse(text);
   if(value.metadata.records.length>100)throw Error('Selecione um backup com até 100 registros para importação individual.');
   if(typeof cloud.importEducationalBackup!=='function')throw Error('Importação indisponível.');
   const images=new Map(value.images.map(i=>[i.path,i])),existing=new Set(data.products.map(p=>p.id));
   const form=append(output,'div');form.className='space';
   append(form,'p','Selecione os materiais habilitados para importação. Informe o preço de cada seleção. Os novos cadastros permanecem inativos e com estoque zero.');
   const all=append(form,'button','Selecionar todos disponíveis');all.type='button';all.className='secondary';
   const items=[];
   for(const row of value.metadata.records){
    const section=append(form,'section');section.className='card space';
    const image=images.get(row.photo_path||row.photo_paths[0]);
    const eligible=await educationalImportEligible(row,image);if(!current())return;
    const label=append(section,'label'),check=document.createElement('input');check.type='checkbox';check.disabled=existing.has(row.id)||!eligible;label.append(check,document.createTextNode(' '+row.name));
    append(section,'p',row.description);
    if(image&&image.mime==='image/png'&&image.base64.startsWith('iVBORw0KGgo')){
     const preview=append(section,'img');preview.alt='Capa do material';preview.width=110;preview.loading='lazy';preview.src='data:image/png;base64,'+image.base64;
    }
    const priceLabel=append(section,'label','Preço (R$)'),price=document.createElement('input');price.type='text';price.inputMode='decimal';price.placeholder='0,00';price.disabled=check.disabled;priceLabel.append(price);
    const result=append(section,'p',existing.has(row.id)?'Já cadastrado — não será sobrescrito.':!eligible?'Não habilitado para importação comercial.':'Elegível · cadastro inativo · estoque 0');
    items.push({row,image,check,price,result});
   }
   all.addEventListener('click',()=>{if(!current()||busy)return;for(const i of items)if(!i.check.disabled)i.check.checked=true;});
   const submit=append(form,'button','Importar selecionados na loja');submit.type='button';submit.className='primary';
   submit.addEventListener('click',async()=>{
    if(!current()||busy||submit.disabled)return;
    const selected=items.filter(i=>i.check.checked&&!i.check.disabled);
    if(!selected.length){status.textContent='Selecione ao menos um material.';return;}
    let prices;try{prices=selected.map(i=>C.cents(i.price.value));}catch(err){status.textContent=err.message;return;}
    if(!window.confirm('Criar '+selected.length+' cadastro(s) inativo(s) na loja, com os preços informados e estoque zero?'))return;
    busy=true;submit.disabled=trigger.disabled=all.disabled=true;
    for(const i of items){i.price.disabled=true;i.check.disabled=true;}
    let imported=0,skipped=0,failed=0;
    try{
     for(const [index,i] of selected.entries()){
      if(!current())return;
      try{
       if(!await educationalImportEligible(i.row,i.image))throw Error('Registro ou capa não habilitado.');if(!current())return;
       const imgBytes=Uint8Array.from(atob(i.image.base64),c=>c.charCodeAt(0));
       const blob=await context.sanitizePhoto(new File([imgBytes],'capa.png',{type:'image/png'}));if(!current())return;
       const path=await cloud.uploadShopPhoto(blob);if(!current())return;
       const {id,name,category,description,payment_name,featured}=i.row;
       const saved=await cloud.importEducationalBackup(source,{id,name,category,description,payment_name,featured},prices[index],path);
       if(!current())return;
       if(saved?.status==='imported'){imported++;i.result.textContent='Importado na loja (inativo).';}
       else if(saved?.status==='skipped'){skipped++;i.result.textContent='Já existente — preservado.';}
       else throw Error('Resposta inválida.');
      }catch(err){if(!current())return;failed++;i.result.textContent='Falha: '+(err?.message||'não importado');}
     }
     status.textContent=imported+' importados · '+skipped+' ignorados · '+failed+' erros. Os produtos importados estão inativos.';
     const refresh=append(form,'button','Atualizar lista da loja');refresh.type='button';refresh.className='secondary';
     refresh.addEventListener('click',()=>{if(current()&&!busy){homeLast=0;void load(true);}});
    }finally{if(token===generation){busy=false;trigger.disabled=false;}}
   });
   status.textContent=items.length+' registros encontrados · '+items.filter(i=>!i.check.disabled).length+' disponíveis para importar. Escolha os desejados.';
  }catch(err){if(current())status.textContent=err?.message||'Não foi possível validar o arquivo.';}
  finally{if(token===generation){busy=false;trigger.disabled=input.disabled=false;}}
 }
 function showShopPaymentSettings(){
  if(!data?.can_manage||document.querySelector('dialog[open]'))return;
  const dialog=document.createElement('dialog');
  dialog.className='shop-payment-settings-dialog';
  dialog.setAttribute('aria-label','Configurações da loja e do Mercado Pago');
  dialog.innerHTML='<form method="dialog"><button type="submit" class="icon-btn" aria-label="Fechar configurações">×</button></form><iframe src="/admin/?admin=shop-payments" title="Configurações da loja e do Mercado Pago"></iframe>';
  const frame=dialog.querySelector('iframe');
  const controls=dialog.querySelector('form');
  let resize;
  frame.addEventListener('load',()=>{
   resize?.disconnect();
   const app=frame.contentDocument?.querySelector('.shop-payment-settings-page #app');
   if(!app)return;
   const fit=()=>dialog.style.setProperty('--shop-settings-height',(app.offsetHeight+controls.offsetHeight+18)+'px');
   fit();
   if(typeof ResizeObserver==='function'){
    resize=new ResizeObserver(fit);
    resize.observe(app);
   }
  });
  dialog.addEventListener('close',()=>{resize?.disconnect();dialog.remove();},{once:true});
  document.body.append(dialog);
  dialog.showModal();
 }
 document.addEventListener('click',event=>{if(event.target.closest('[data-shop-payment-settings]'))showShopPaymentSettings();});
 function manager(){const fresh=newOrderCount();return `<div class="shop-admin-head"><div class="shop-admin-title"><h2>Gerenciar loja</h2><button class="icon-btn" type="button" data-shop-payment-settings aria-label="Configurações da loja e do Mercado Pago" title="Configurações da loja e do Mercado Pago"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m10 3-.6 2.4-1.4.8-2.4-.7-2 3.5 1.8 1.7v1.6l-1.8 1.7 2 3.5 2.4-.7 1.4.8.6 2.4h4l.6-2.4 1.4-.8 2.4.7 2-3.5-1.8-1.7v-1.6l1.8-1.7-2-3.5-2.4.7-1.4-.8L14 3z"/><circle cx="12" cy="11.5" r="3"/></svg></button></div><div class="shop-admin-actions">${button('new','＋ Adicionar produto','','primary')}${button('bulk','Gerenciamento em massa')}${data.can_manage_orders===false?'':button('manage_orders',`Pedidos${fresh?` (${fresh} novos)`:''}`)+button('settings','Entrega e condições')+button('promotions','Promoções',data.promotions_ready?'':'disabled')+button('coupons','Cupons e origem',data.promotions_ready?'':'disabled')}</div></div>${!data.shop_extensions?.gallery?'<p class="sub">Atualize a estrutura da loja no Supabase para ativar várias fotos e exclusão de produtos.</p>':''}${!data.promotions_ready?'<p class="sub">Promoções e cupons precisam da atualização de descontos no Supabase.</p>':''}${inventoryBackupControls()}${orderDashboard(false)}<div class="shop-manage-list">${data.products.map(p=>`<div class="card shop-manage-row">${p.photo_url?`<img class="shop-manage-photo" src="${e(p.photo_url)}" alt="" width="64" height="64">`:''}<div class="shop-manage-copy"><strong>${e(p.name)}</strong><p class="sub">${C.money(p.price_cents)} · ${p.stock} disponíveis · ${p.active?'Publicado':'Rascunho'}</p></div><div class="shop-manage-tools">${button('edit','Editar',`data-id="${e(p.id)}"`)}${productLinkButton(p)}${data.shop_extensions?.duplicate_product?button('duplicate_product',duplicateIcon,`data-id="${e(p.id)}" aria-label="Duplicar produto" title="Duplicar produto"`,'icon-btn'):''}${button('delete_product',trash,`data-id="${e(p.id)}" aria-label="Excluir ${e(p.name)}" title="Excluir produto" ${data.shop_extensions?.delete_product?'':'disabled'}`,'icon-btn shop-delete-product')}</div></div>`).join('')||empty('Cadastre seu primeiro produto','Adicione fotos, descrição, preço e estoque para publicar.')}</div>`}
 function visibilityEditor(){
  if(!product.id||!data.shop_extensions?.member_visibility)return '';
  return `<details class="shop-product-visibility" data-shop-visibility="${e(product.id)}">
   <summary aria-label="Visibilidade do produto" title="Visibilidade do produto"><span aria-hidden="true">›</span></summary>
   <div class="shop-visibility-content">
    <label>Visibilidade<select data-visibility-mode disabled>${Object.entries(visibilityNames).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></label>
    <div data-visibility-recipients hidden>
     <label>Pesquisar por nome ou e-mail<input type="search" maxlength="120" autocomplete="off" data-visibility-search></label>
     <p class="sub" data-visibility-count></p>
     <div class="shop-visibility-members" data-visibility-members></div>
     <button type="button" class="secondary" data-visibility-more hidden>Carregar mais</button>
    </div>
    <p class="sub" role="status" data-visibility-status></p>
   </div>
  </details>`;
 }
 function mountVisibility(host){
  const token=generation,id=host.dataset.shopVisibility;
  const selector=host.querySelector('[data-visibility-mode]');
  const recipients=host.querySelector('[data-visibility-recipients]');
  const search=host.querySelector('[data-visibility-search]');
  const members=host.querySelector('[data-visibility-members]');
  const more=host.querySelector('[data-visibility-more]');
  const status=host.querySelector('[data-visibility-status]');
  const count=host.querySelector('[data-visibility-count]');
  let sequence=0,after=null,mode=null,total=0,timer,writing=false;
  const current=()=>host.isConnected&&generation===token;
  async function read(append=false){
   if(!current()||!host.open)return;
   const request=++sequence;
   more.hidden=true;
   if(!append){after=null;members.replaceChildren();}
   status.textContent='Consultando visibilidade…';
   try{
    const result=await rpc('visibility_members',{product_id:id,search:search.value,after});
    if(!current()||request!==sequence)return;
    mode=result.mode;selector.value=mode;selector.disabled=false;
    recipients.hidden=mode==='public';
    total=result.selected_count;count.textContent=`${total} selecionado(s)`;
    if(mode!=='public'){
     members.insertAdjacentHTML('beforeend',result.members.map(row=>`<label class="check shop-visibility-member">
      <input type="checkbox" data-visibility-user="${e(row.id)}" aria-label="${mode==='blocklist'?'Bloquear':'Autorizar'} ${e(row.display_name)}" ${row.selected?'checked':''}>
      <span data-visibility-avatar></span><span>${e(row.display_name)}</span>
     </label>`).join('')||(!append?'<p class="sub">Nenhum membro encontrado.</p>':''));
     for(const row of result.members){
      if(!row.avatar_path||!window.NeoCloud.communityAvatarURL)continue;
      const input=[...members.querySelectorAll('[data-visibility-user]')].find(node=>node.dataset.visibilityUser===row.id);
      const slot=input?.parentElement.querySelector('[data-visibility-avatar]');
      void window.NeoCloud.communityAvatarURL(row.avatar_path).then(url=>{
       if(!current()||request!==sequence||!slot?.isConnected||!/^https:\/\//i.test(url))return;
       const img=document.createElement('img');img.src=url;img.alt='';slot.replaceChildren(img);
      }).catch(()=>{});
     }
     after=result.members.at(-1)?.id??after;
     more.hidden=result.members.length<30;
    }
    status.textContent='';
   }catch{
    if(!current()||request!==sequence)return;
    status.textContent='Não foi possível consultar. Reabra a seção para tentar novamente.';
   }
  }
  host.addEventListener('toggle',()=>{if(host.open)void read();else {sequence++;clearTimeout(timer);}});
  search.addEventListener('input',()=>{sequence++;clearTimeout(timer);timer=setTimeout(()=>void read(),240);});
  more.addEventListener('click',()=>void read(true));
  selector.addEventListener('change',async()=>{
   if(writing||!mode)return;
   writing=true;sequence++;clearTimeout(timer);
   const next=selector.value;
   selector.disabled=true;recipients.hidden=true;status.textContent='Salvando…';
   try{
    await rpc('visibility_mode',{product_id:id,mode:next});
    visibilityDirty=true;
    if(current()){mode=next;await read();}
   }catch{if(current()){selector.value=mode;recipients.hidden=mode==='public';status.textContent='Falha ao salvar o modo. Tente novamente.';}}
   finally{writing=false;if(current())selector.disabled=false;}
  });
  members.addEventListener('change',async event=>{
   const field=event.target;
   if(!field.dataset.visibilityUser||writing||!mode)return;
   writing=true;clearTimeout(timer);
   const controls=[...members.querySelectorAll('input'),search,more,selector];
   for(const control of controls)control.disabled=true;
   const requested=field.checked;
   status.textContent='Salvando…';
   try{
    const saved=await rpc('visibility_set',{product_id:id,user_id:field.dataset.visibilityUser,list:mode,selected:requested});
    visibilityDirty=true;
    if(current()){
     field.checked=saved.selected===true;total=saved.selected_count;
     count.textContent=`${total} selecionado(s)`;status.textContent='Salvo.';
    }
   }catch{if(current()){field.checked=!requested;status.textContent='Falha ao salvar. Tente novamente.';}}
   finally{writing=false;if(current())for(const control of controls)control.disabled=false;}
  });
  return read;
 }
 document.addEventListener('click',event=>{
  const summary=event.target.closest?.('[data-shop-visibility] > summary');
  const host=summary?.parentElement;
  if(host&&!visibilityPanels.has(host))visibilityPanels.set(host,mountVisibility(host));
 },true);
 function costEditor(){
  if(!data.can_manage)return '';
  return `<details class="shop-cost-editor" data-shop-cost="${e(product.id||'')}"><summary>Custos e aquisições</summary>
   ${product.id?`<p role="status" class="sub" data-cost-status></p>
   <form class="space" data-cost-form hidden>
    <fieldset class="space" data-cost-fields>
     <label>Tipo de lançamento<select name="entry_kind" required><option value="">Selecione</option><option value="cost_only">Informar custo sem alterar estoque</option><option value="acquisition">Registrar aquisição e aumentar estoque</option></select></label>
     <div class="form-grid">
      <label>Moeda<select name="currency"><option value="BRL">Real (BRL)</option><option value="USD">Dólar (USD)</option></select></label>
      ${field('unit_cost','Custo unitário','text','','required inputmode="decimal" maxlength="20"')}
      ${field('quantity','Quantidade de referência ou adquirida','number','','required min="1" max="1000000" step="1"')}
      ${field('acquired_on','Data de referência ou aquisição','date','','required')}
     </div>
     <fieldset class="form-grid" data-cost-fx hidden disabled><legend>Câmbio histórico</legend>
      ${field('fx_rate','Reais por dólar','text','','required inputmode="decimal" maxlength="18"')}
      ${field('fx_source','Fonte do câmbio','text','','required maxlength="160"')}
      ${field('fx_on','Data do câmbio','date','','required')}
     </fieldset>
    </fieldset>
    <output class="sub" data-cost-preview></output>
    <button type="submit" class="secondary" data-cost-save>Registrar lançamento</button>
   </form>
   <button type="button" class="secondary" data-cost-refresh hidden>Atualizar dados</button>
   <ul class="shop-cost-history" data-cost-history></ul>
   <button type="button" class="secondary" data-cost-more hidden>Ver lançamentos anteriores</button>`:'<p class="sub">Salve o produto para registrar custos e aquisições.</p>'}
   </details>`;
 }
 function costDecimal(value,integer,fraction){
  const text=value.trim().replace(',','.');
  if(!new RegExp(`^[0-9]{1,${integer}}(?:\\.[0-9]{1,${fraction}})?$`).test(text))throw Error('Informe um valor decimal sem separador de milhar.');
  return text;
 }
 function costMoney(value){
  const [whole,fraction='']=String(value).split('.');
  return 'R$ '+whole.replace(/\B(?=(\d{3})+(?!\d))/g,'.')+','+fraction.padEnd(2,'0');
 }
 function costPreview(unit,rate,quantity){
  const parts=[unit,rate].map(value=>value.split('.'));
  const scale=parts.reduce((sum,p)=>sum+(p[1]?.length||0),0);
  const amount=parts.reduce((total,p)=>total*BigInt(p.join('')),1n);
  const decimal=value=>{
   const digits=value.toString().padStart(scale+1,'0');
   return scale?digits.slice(0,-scale)+'.'+digits.slice(-scale).replace(/0+$/,''):digits;
  };
  return [costMoney(decimal(amount)),costMoney(decimal(amount*BigInt(quantity)))];
 }
 function mountCosts(host){
  const token=generation,id=host.dataset.shopCost;
  const form=host.querySelector('[data-cost-form]'),fields=host.querySelector('[data-cost-fields]');
  const fx=host.querySelector('[data-cost-fx]'),status=host.querySelector('[data-cost-status]');
  const history=host.querySelector('[data-cost-history]'),preview=host.querySelector('[data-cost-preview]');
  const save=host.querySelector('[data-cost-save]'),refresh=host.querySelector('[data-cost-refresh]');
  const more=host.querySelector('[data-cost-more]');
  const field=name=>form.querySelector('[name='+name+']');
  const sameEditor=()=>token===generation&&mode==='product'&&product.id===id;
  const current=()=>sameEditor()&&host.isConnected;
  let latest,next,working=false;
  function syncStock(stock){
   const input=document.querySelector('[data-shop-form=product] [name=stock]');
   const row=data.products.find(row=>row.id===id);
   if(input&&row&&input.value!==''&&Number(input.value)===row.stock){
    input.value=String(stock);
    product.stock=stock;
   }
   if(row)row.stock=stock;
  }
  function render(result,append=false){
   if(!append){latest=result;syncStock(result.stock);history.replaceChildren();}
   next=result.next;
   more.hidden=!next;
   for(const row of result.history){
    const item=document.createElement('li');
    const original=row.currency==='USD'?` · USD ${row.unit_cost.replace('.',',')} · câmbio ${row.fx_rate.replace('.',',')} · ${row.fx_on} · ${row.fx_source}`:'';
    item.textContent=`${row.acquired_on} · ${row.entry_kind==='acquisition'?'Entrada de estoque':'Somente custo'} · ${row.quantity} un. · ${costMoney(row.brl_unit)} / un. · ${costMoney(row.brl_total)} total${original}`;
    history.append(item);
   }
  }
  async function read(append=false){
   if(working||!current())return;
   working=true;refresh.hidden=true;more.disabled=true;
   status.textContent='Consultando custos…';
   try{
    const result=await window.NeoCloud.shopCosts('read',{product_id:id,...(append?{before:next}:{})});
    if(!current())return;
    render(result,append);
    form.hidden=false;
    status.textContent=history.childElementCount?'Histórico de lançamentos':'Custo não informado.';
   }catch(err){
    if(current()){
     status.textContent=['PGRST202','42883'].includes(err.code)?'Custos indisponíveis neste ambiente.':'Não foi possível consultar os custos.';
     refresh.hidden=false;
    }
   }finally{working=false;more.disabled=false;}
  }
  function updatePreview(){
   const usd=field('currency').value==='USD';
   fx.hidden=!usd;fx.disabled=!usd;
   try{
    const quantity=field('quantity').value;
    if(!/^[1-9][0-9]{0,6}$/.test(quantity))return void(preview.textContent='');
    const [unit,total]=costPreview(costDecimal(field('unit_cost').value,11,8),usd?costDecimal(field('fx_rate').value,7,10):'1',quantity);
    preview.textContent=`Prévia · ${unit} por unidade · ${total} total`;
   }catch{preview.textContent='';}
  }
  async function register(event){
   event.preventDefault();
   if(working||busy||mediaBusy||!latest||!current())return;
   let request=costRetries.get(id);
   if(!request){
    const mode=field('entry_kind').value,currency=field('currency').value;
    const stockInput=document.querySelector('[data-shop-form=product] [name=stock]');
    if(mode==='acquisition'&&Number(stockInput?.value)!==latest.stock){
     status.textContent='Resolva a alteração de estoque no formulário do produto antes de registrar uma entrada.';
     return;
    }
    try{
     request={
      product_id:id,request_key:crypto.randomUUID(),revision:latest.revision,expected_stock:latest.stock,
      entry_kind:mode,currency,quantity:field('quantity').value,acquired_on:field('acquired_on').value,
      unit_cost:costDecimal(field('unit_cost').value,11,8),
      ...(currency==='USD'?{fx_rate:costDecimal(field('fx_rate').value,7,10),fx_source:field('fx_source').value,fx_on:field('fx_on').value}:{})
     };
    }catch(err){status.textContent=err.message;return;}
    costRetries.set(id,request);
   }
   busy=true;working=true;save.disabled=true;fields.disabled=true;refresh.hidden=true;
   status.textContent='Registrando lançamento…';
   try{
    const result=await window.NeoCloud.shopCosts('register',request);
    if(token!==generation)return;
    costRetries.delete(id);
    if(!current()){
     if(sameEditor())syncStock(result.stock);
     return;
    }
    render(result);
    form.reset();updatePreview();
    status.textContent='Lançamento registrado.';
   }catch(err){
    if(!current())return;
    const rejected=/^(22|23)/.test(err.code||'')||['40001','42501','PGRST202','42883'].includes(err.code);
    if(rejected)costRetries.delete(id);
    if(err.code==='40001'){latest=null;refresh.hidden=false;}
    status.textContent=err.code==='40001'?'O custo ou estoque mudou. Atualize os dados antes de registrar.':rejected?'Lançamento recusado. Confira os campos e as permissões.':'Não foi possível confirmar. Repita o mesmo envio para consultar o resultado sem duplicar a entrada.';
   }finally{
    if(token===generation)busy=false;
    working=false;save.disabled=false;fields.disabled=costRetries.has(id);
    save.textContent=fields.disabled?'Repetir envio':'Registrar lançamento';
   }
  }
  for(const type of ['input','change'])form.addEventListener(type,updatePreview);
  form.addEventListener('submit',register);
  refresh.addEventListener('click',()=>read());
  more.addEventListener('click',()=>read(true));
  if(costRetries.has(id)){fields.disabled=true;save.textContent='Repetir envio';}
  void read();
 }
 const costPanels=new WeakSet(),costRetries=new Map();
 document.addEventListener('toggle',event=>{
  const host=event.target;
  if(host.open&&host.matches?.('[data-shop-cost]')&&host.dataset.shopCost&&!costPanels.has(host)){
   costPanels.add(host);mountCosts(host);
  }
 },true);
 function productInstallmentEditor(){if(!preparatoryInstallmentConfig||!data?.can_manage)return '';return product.id&&data?.can_manage?'<details class="shop-cost-editor" data-product-installment="'+e(product.id)+'"><summary>Parcelamento e lucro</summary><p class="sub" role="status" data-product-installment-status>Abra para consultar a condição do produto.</p><div data-product-installment-body></div></details>':'<p class="sub">Salve o produto para configurar seu parcelamento individual.</p>';}
 let productInstallmentPolicies=new Map(),cartInstallmentPolicy=null;
 async function readProductInstallments(){
  if(typeof window.NeoCloud?.shopProductInstallments!=='function')return;
  const token=generation;
  try{const ids=(data?.products||[]).filter(p=>p.active&&p.stock>0&&p.shop_store_hidden!==true).map(p=>p.id).slice(0,100);
   const [r,c]=await withShopReadDeadline(()=>Promise.all([window.NeoCloud.shopProductInstallments('read',{product_ids:ids}),window.NeoCloud.shopProductInstallments('cart',{})]),6500);
   if(token!==generation)return;productInstallmentPolicies=new Map((r.products||[]).map(p=>[p.id,p.policy]));cartInstallmentPolicy=c;
  }catch{if(token===generation){productInstallmentPolicies.clear();cartInstallmentPolicy=null;}}
 }
 function productPaymentHint(p,expanded=false){return installmentDisplay(displayPrice(p),expanded,p.id);}
 function cartPaymentHint(amount){return installmentDisplay(amount,true,'cart');}
 function estimateInstallmentMargin(price,cost,base,financing){
  if(![price,cost,base,financing].every(Number.isFinite)||price<=0||cost<0||base<0||financing<0||base+financing>100)return null;
  const fees=Math.round(price*base/100)+Math.round(price*financing/100),net=price-fees;
  return {fees,net,profit:net-cost};
 }
 const sellerReference={confirmed:'29/11/2026',freeLimit:10,processing:2.99,
  financing:[0,4.52,6.61,8.68,10.65,11.95,13.13,14.39,15.62,16.82,18.01,19.17,20.51,21.69,22.68,23.96,25.05,26.17]};
 function sellerReferenceTable(price,cost){
  const percent=n=>n.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+'%';
  const amount=n=>e(C.money(n));
  const rows=sellerReference.financing.map((rate,index)=>{
   const installments=index+1;
   const processing=Math.round(price*sellerReference.processing/100),financing=Math.round(price*rate/100);
   const margin=cost==null?null:estimateInstallmentMargin(price,cost,sellerReference.processing,rate);
   return '<tr><td>'+installments+'x'+(installments>sellerReference.freeLimit?' · fora do limite atual':'')+'</td><td>'+percent(rate)+'</td><td>'+amount(processing)+'</td><td>'+amount(financing)+'</td><td>'+amount(price-processing-financing)+'</td><td>'+(margin?amount(margin.profit)+' · '+percent(margin.profit*100/price):'Custo não informado')+'</td></tr>';
  }).join('');
  return '<details class="space"><summary>Tarifas informadas pelo administrador · '+sellerReference.confirmed+'</summary><p class="sub">Conta de Produção: Parcelado Vendedor até '+sellerReference.freeLimit+'x, com tarifa de venda de '+percent(sellerReference.processing)+'. Nenhum mínimo personalizado informado para 2x a 10x. Estimativa por parcela escolhida, sujeita à confirmação do Mercado Pago. As linhas de 11x a 18x são referências de tarifa.</p><div class="shop-installment-table"><table><thead><tr><th>Parcelas</th><th>Taxa de financiamento</th><th>Processamento</th><th>Financiamento</th><th>Líquido</th><th>Lucro e margem</th></tr></thead><tbody>'+rows+'</tbody></table></div></details>';
 }
 async function mountProductInstallment(host){
  if(!preparatoryInstallmentConfig||!data?.can_manage)return;
  const id=host.dataset.productInstallment,token=generation,status=host.querySelector('[data-product-installment-status]'),body=host.querySelector('[data-product-installment-body]');
  if(host.dataset.loading||host.dataset.loaded)return;host.dataset.loading='1';status.textContent='Consultando…';
  const current=()=>token===generation&&product.id===id&&host.isConnected;
  const render=(r,observed=[])=>{
   if(!current())return;
   const cfg=r.configured;const rule=cfg?.mode==='seller'?'até '+cfg.max+'x, até '+cfg.free+'x sem juros':cfg?.mode==='buyer'?'até '+cfg.max+'x com juros do comprador':'condições do Mercado Pago';status.textContent=(cfg?(cfg.source==='general'?'Regra geral: ':'Regra individual: ')+rule+'. ':'')+'Configuração preparatória: ainda não altera o checkout nem anuncia parcelas sem juros.';
   body.innerHTML='<form data-product-installment-form class="space"><label>Condição<select name="policy"><option value="default">Padrão da loja</option><option value="buyer">Juros por conta do comprador</option><option value="seller">Sem juros · loja assume o custo</option></select></label><label data-product-max>Máximo total de parcelas<input name="max" type="number" min="1" max="18" required></label><label data-product-free>Máximo sem juros<select name="free">'+Array.from({length:11},(_,i)=>'<option value="'+(i+2)+'">'+(i+2)+'x</option>').join('')+'</select></label><button class="secondary" type="submit">Salvar condição</button></form><div class="space"><h3>Simulação financeira</h3><p class="sub">Estimativa com tarifa observada da modalidade escolhida ou referência manual alternativa. Não é tarifa contratual garantida. Não inclui frete, impostos nem outros custos.</p><p>Preço salvo: '+e(C.money(r.price_cents))+' · Custo de referência: '+(r.unit_cost_cents==null?'não informado':e(C.money(Math.round(Number(r.unit_cost_cents)))))+'</p><div class="form-grid"><label>Tarifa de recebimento (%)<input data-base-fee type="number" min="0" max="100" step="0.01" placeholder="Consultar contrato"></label><label>Custo de parcelamento (%)<input data-finance-fee type="number" min="0" max="100" step="0.01" placeholder="Consultar contrato"></label></div><output data-margin-preview class="sub">Informe as tarifas para simular o valor líquido e lucro.</output></div>';
   const price=displayPrice(data?.products?.find(row=>row.id===id)||{price_cents:r.price_cents});
   const conditions=observed.filter(row=>[row.gross_cents,row.processing_cents,row.financing_cents,row.net_cents].every(Number.isSafeInteger)&&row.gross_cents>0&&row.processing_cents>=0&&row.financing_cents>=0&&row.net_cents>=0&&row.gross_cents===row.processing_cents+row.financing_cents+row.net_cents&&Number.isSafeInteger(row.samples)&&row.samples>0);
   const baseFee=body.querySelector('[data-base-fee]'),financeFee=body.querySelector('[data-finance-fee]');
   const selector=document.createElement('select');
   selector.setAttribute('aria-label','Fonte das tarifas para simulação');
   selector.innerHTML='<option value="">Referência manual (alternativa)</option>'+conditions.map((row,i)=>'<option value="'+i+'">'+e(row.method)+' · '+e(row.installments)+'x · '+e(row.samples)+' venda(s) conciliada(s)</option>').join('');
   body.querySelector('[data-margin-preview]').before(selector);
   const priceNote=document.createElement('p');priceNote.className='sub';
   priceNote.textContent='Preço usado na simulação: '+C.money(price)+' · desconto anunciado: '+C.money(Math.max(0,r.price_cents-price));
   selector.before(priceNote);
   if(data?.settings?.payment_environment==='production'&&price>0){
    const cost=r.unit_cost_cents==null?null:Math.round(Number(r.unit_cost_cents));
    body.insertAdjacentHTML('beforeend',sellerReferenceTable(price,cost));
   }
   const form=body.querySelector('form'),policy=form.elements.policy,free=form.elements.free;
   const max=form.elements.max;max.value=String(r.max_installments??r.configured?.max??12);policy.value=r.policy;free.value=String(Math.max(2,r.free_installments));
   const toggle=()=>{const seller=policy.value==='seller';if(seller&&Number(max.value)<2)max.value='2';const cap=Math.min(12,Math.max(2,Math.floor(Number(max.value)||2))),old=Math.min(cap,Math.max(2,Number(free.value)||2));free.innerHTML=Array.from({length:cap-1},(_,i)=>'<option value="'+(i+2)+'">'+(i+2)+'x</option>').join('');free.value=String(old);form.querySelector('[data-product-free]').hidden=!seller;free.disabled=!seller;max.disabled=policy.value==='default';form.querySelector('[data-product-max]').hidden=max.disabled;};policy.onchange=toggle;max.oninput=toggle;toggle();
   const update=()=>{const base=body.querySelector('[data-base-fee]').value,finance=body.querySelector('[data-finance-fee]').value,out=body.querySelector('[data-margin-preview]');
    const m=base!==''&&finance!==''&&r.unit_cost_cents!=null?estimateInstallmentMargin(price,Math.round(Number(r.unit_cost_cents)),Number(base),Number(finance)):null;
    out.textContent=m?'Tarifas: '+C.money(m.fees)+' · Líquido: '+C.money(m.net)+' · Lucro estimado: '+C.money(m.profit)+' · Margem: '+(m.profit*100/price).toLocaleString('pt-BR',{maximumFractionDigits:2})+'%':'Informe as duas tarifas e o custo do produto para simular.';
   };
   baseFee.oninput=financeFee.oninput=()=>{selector.value='';update();};
   selector.onchange=()=>{
    const row=selector.value===''?null:conditions[Number(selector.value)];
    if(row){
     baseFee.value=(100*row.processing_cents/row.gross_cents).toFixed(2);
     financeFee.value=(100*row.financing_cents/row.gross_cents).toFixed(2);
    }else baseFee.value=financeFee.value='';
    update();
   };
   if(conditions.length){selector.value='0';selector.onchange();}else body.querySelector('[data-margin-preview]').textContent='Nenhuma tarifa conciliada para seleção. Referência manual opcional, não sincronizada.';
   form.onsubmit=async ev=>{ev.preventDefault();ev.stopPropagation();const submit=form.querySelector('button');if(submit.disabled||!current())return;submit.disabled=true;try{const saved=await window.NeoCloud.shopProductInstallments('save',{product_id:id,policy:policy.value,max_installments:max.disabled?null:Number(max.value),free_installments:policy.value==='seller'?Number(free.value):1});if(current()){render(saved,observed);status.textContent='Condição salva. '+status.textContent;}}catch(err){if(current())status.textContent=err.message||'Não foi possível salvar.';}finally{submit.disabled=false;}};
  };
  try{const [r,fees]=await Promise.all([
    window.NeoCloud.shopProductInstallments('admin_read',{product_id:id}),
    window.NeoCloud.shopPaymentIntegration('seller_fees_status',{environment:data.settings.payment_environment}).catch(()=>null)
   ]);if(current()){host.dataset.loaded='1';render(r,Array.isArray(fees?.rows)?fees.rows:[]);}}catch{if(current())status.textContent='Configuração ainda indisponível. Atualize o servidor.';}finally{delete host.dataset.loading;}
 }
 document.addEventListener('toggle',ev=>{const h=ev.target;if(h.matches?.('[data-product-installment]')&&h.open)void mountProductInstallment(h);},true);

 function productForm(){const max=data.shop_extensions?.gallery?6:1,categories=[...new Set(data.products.map(p=>p.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));return `${button('manage','‹ Voltar')}<section class="card space"><div class="shop-product-form-head"><h2>${product.id?'Editar produto':'Adicionar produto'}</h2>${product.id?'<div class="shop-manage-tools">'+productLinkButton(product)+button('delete_product',trash,`data-id="${e(product.id)}" aria-label="Excluir produto" title="Excluir produto" ${data.shop_extensions?.delete_product?'':'disabled'}`,'icon-btn shop-delete-product')+'</div>':''}</div>${visibilityEditor()}<form data-shop-form="product" class="space"><fieldset class="shop-editor-photos"><legend>Fotos do produto <small>${productImages.length}/${max}</small></legend><p class="sub">${max>1?'Adicione até 6 fotos. A primeira será a capa do produto.':'Foto de capa. Outras fotos ficam disponíveis após atualizar a estrutura da loja.'}</p><div class="shop-photo-editor-grid">${productImages.map((image,index)=>`<div class="shop-editor-photo">${image.url?`<img src="${e(image.url)}" alt="Foto ${index+1} do produto" width="150" height="150">`:'<span class="sub">Prévia indisponível</span>'}<div>${index===0?'<span class="tag">Capa</span>':button('photo_cover','Usar como capa',`type="button" data-index="${index}"`,'text-btn')}${button('photo_remove',trash,`type="button" data-index="${index}" aria-label="Remover foto ${index+1}"`,'icon-btn shop-delete-product')}</div></div>`).join('')}</div><label class="secondary file-label shop-add-photos">${mediaBusy?'Preparando fotos…':'＋ Adicionar '+(max>1?'fotos':'foto')}<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" ${max>1?'multiple':''} data-shop-photo ${mediaBusy||productImages.length>=max?'disabled':''} hidden></label><p class="sub">As alterações nas fotos só entram no catálogo ao salvar o produto.</p></fieldset>${field('name','Nome do produto','text',product.name||'','required minlength="3" maxlength="120"')}${field('payment_name','Nome no pagamento','text',product.payment_name||product.name||'','required minlength="2" maxlength="120" placeholder="Ex.: Protocolo"')}<p class="sub">Este segundo nome aparece no checkout e no comprovante do Mercado Pago.</p><label>Descrição<textarea name="description" rows="5" maxlength="5000">${e(product.description||'')}</textarea></label><div class="form-grid">${field('category','Categoria','text',product.category||'','required maxlength="40" list="shop-category-list" autocomplete="off" placeholder="Selecione ou escreva uma nova"')}<datalist id="shop-category-list">${categories.map(c=>`<option value="${e(c)}"></option>`).join('')}</datalist>${field('price','Preço em reais','text',product.price??(product.price_cents?String(product.price_cents/100).replace('.',','):''),'required inputmode="decimal"')}${field('stock','Estoque disponível','number',product.stock??0,'required min="0" max="1000000" step="1"')}</div><label class="shop-featured-choice"><input name="featured" type="checkbox" ${product.featured?'checked':''}><span aria-hidden="true">★</span><span>Destacar na tela inicial</span></label><label class="shop-accept"><input name="active" type="checkbox" ${product.active?'checked':''}> Publicar no catálogo</label><button class="primary full space" ${mediaBusy?'disabled':''}>Salvar produto</button></form>${productInstallmentEditor()}${costEditor()}</section>`}
 const states=['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
 function shippingRules(){const rules=data.settings.shipping_by_state||{},available=states.filter(state=>!Object.hasOwn(rules,state));return `<section class="shop-shipping-rules"><div><h3>Frete por estado</h3><p class="sub">Cadastre somente as exceções. Nos demais estados será usado o frete padrão do Brasil.</p></div><div class="form-grid shop-shipping-add"><label>Estado<select data-shipping-state><option value="">Selecione</option>${available.map(state=>`<option>${state}</option>`).join('')}</select></label>${field('shipping_state_value','Valor do frete (R$)','text','','inputmode="decimal" placeholder="0,00"')}<button type="button" class="secondary" data-shop="add_shipping_rule" ${available.length?'':'disabled'}>Adicionar estado</button></div><div class="shop-shipping-list">${Object.entries(rules).sort().map(([state,cents])=>`<div class="shop-shipping-row"><strong>${e(state)}</strong><span>${Number(cents)===0?'Grátis':C.money(Number(cents))}</span>${button('remove_shipping_rule','Remover',`type="button" data-state="${e(state)}"`,'text-btn')}</div>`).join('')||'<p class="sub">Nenhuma exceção cadastrada.</p>'}</div></section>`}
 function preserveSettingsForm(){const form=document.querySelector('[data-shop-form=settings]');if(!form)return;const values=Object.fromEntries(new FormData(form)),s=data.settings;for(const key of ['seller_name','seller_document','business_address','support_email','returns_policy'])if(Object.hasOwn(values,key))s[key]=values[key];if(values.shipping!==undefined)try{s.shipping_cents=C.cents(values.shipping,true)}catch{}if(values.delivery_min)s.delivery_min=Number(values.delivery_min);if(values.delivery_max)s.delivery_max=Number(values.delivery_max);s.shipping_ready=values.shipping_ready==='on';}
 function settingsForm(){const s=data.settings;return `${button('manage','‹ Voltar')}<section class="card space"><h2>Entrega e condições da loja</h2><form data-shop-form="settings" class="space">${field('seller_name','Nome da loja ou responsável','text',s.seller_name,'required maxlength="120"')}${field('seller_document','CPF ou CNPJ do responsável','text',s.seller_document||'','required inputmode="numeric" maxlength="14"')}${field('business_address','Endereço comercial','text',s.business_address||'','required maxlength="250"')}${field('support_email','E-mail de atendimento','email',s.support_email,'required maxlength="254"')}<label>Condições de troca e devolução<textarea name="returns_policy" required minlength="10" maxlength="4000" rows="5">${e(s.returns_policy)}</textarea></label><div class="form-grid">${field('shipping','Frete padrão para o Brasil (R$)','text',String(s.shipping_cents/100).replace('.',','),'required inputmode="decimal"')}${field('delivery_min','Prazo mínimo (dias úteis)','number',s.delivery_min,'required min="1" max="90"')}${field('delivery_max','Prazo máximo (dias úteis)','number',s.delivery_max,'required min="1" max="120"')}</div>${shippingRules()}<label class="shop-accept"><input name="shipping_ready" type="checkbox" ${s.shipping_ready?'checked':''}> Entrega e prazo conferidos pela loja</label><p class="notice">Mercado Pago: ${s.payments_ready?'habilitado em '+e(s.payment_environment):'integração pendente de configuração e validação no servidor'}.</p><button class="primary full">Salvar configurações</button></form></section>`}
 function homeSupport(ctx){
  const available=ctx.cloud&&ctx.user?.id&&typeof window.NeoSupport?.view==='function'&&typeof window.NeoCloud?.support==='function';
  const icon='<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 14v-2a9 9 0 0 1 18 0v3a4 4 0 0 1-4 4h-3"/><rect x="3" y="12" width="4" height="5" rx="1"/><rect x="17" y="12" width="4" height="5" rx="1"/></svg>';
  const message=icon+'<span>Não encontrou o que procura? Fale com nosso atendimento para consultar a disponibilidade.</span>';
  return available
   ? `<button type="button" class="shop-home-support" data-shop-home-support data-go="comunidade" data-support-shortcut="true">${message}</button>`
   : `<div class="shop-home-support">${message}<small>Atendimento indisponível nesta sessão.</small></div>`;
 }
 function home(ctx=context){const p=homeProducts[homeIndex];return `<section class="card shop-home" data-shop-home aria-label="Destaques da loja" aria-roledescription="carrossel"><div class="between"><div><span class="eyebrow">LOJA NEOPEP</span><h2>Encontre o que você procura.</h2></div><button class="text-btn" data-go="loja">Ver loja ↗</button></div>${p?`<div class="shop-home-slide"><button class="shop-home-image" data-featured-product="${e(p.id)}" aria-label="Ver ${e(p.name)}">${offerBadge(p)}${p.photo_url?`<img src="${e(p.photo_url)}" alt="${e(p.name)}" width="300" height="240" loading="lazy">`:bag}</button><div><span class="tag">Em destaque</span><h3>${e(p.name)}</h3>${offerPrice(p)}<button class="primary space" data-featured-product="${e(p.id)}">Comprar</button></div></div>${homeProducts.length>1?`<div class="shop-carousel-controls"><button class="icon-btn" data-featured-step="-1" aria-label="Produto anterior">‹</button><span>${homeIndex+1} / ${homeProducts.length}</span><button class="icon-btn" data-featured-step="1" aria-label="Próximo produto">›</button><button class="text-btn" data-featured-pause aria-pressed="${homePaused}" aria-label="${homePaused?'Retomar':'Pausar'} carrossel">${homePaused?'▶':'Ⅱ'}</button></div>`:''}`:'<div class="shop-home-empty"><span class="shop-home-bag" aria-hidden="true">'+bag+'</span><p>Conheça os produtos disponíveis e escolha o que combina com você.</p><button class="secondary" data-go="loja">Explorar loja</button></div>'}${homeSupport(ctx)}</section>`}
 function paintHome(){const root=document.querySelector('[data-shop-home]');if(!root)return;const active=document.activeElement,step=active?.dataset?.featuredStep,pause=active?.hasAttribute?.('data-featured-pause');root.outerHTML=home();if(step)document.querySelector('[data-featured-step="'+step+'"]')?.focus({preventScroll:true});else if(pause)document.querySelector('[data-featured-pause]')?.focus({preventScroll:true});else if(active?.hasAttribute?.('data-shop-home-support'))document.querySelector('[data-shop-home-support]')?.focus({preventScroll:true})}
 async function loadHome(ctx){context=ctx;session(ctx.user);if(!owner||homeBusy||homeLast&&Date.now()-homeLast<60000)return;homeBusy=true;const token=generation,request=++homeRequest;try{const result=await rpc('featured');if(token!==generation||request!==homeRequest)return;const rows=result.products||[];await Promise.all(rows.map(async p=>{if(!p.photo_path)return;try{p.photo_url=await window.NeoCloud.shopPhotoURL(p.photo_path)}catch{p.photo_url=''}}));if(token!==generation||request!==homeRequest)return;homeProducts=rows;homeIndex=Math.min(homeIndex,Math.max(0,rows.length-1));homeLast=Date.now();paintHome()}catch{if(token===generation)homeLast=Date.now()}finally{if(token===generation&&request===homeRequest)homeBusy=false}}
 document.addEventListener('click',event=>{const step=event.target.closest('[data-featured-step]'),pause=event.target.closest('[data-featured-pause]'),buy=event.target.closest('[data-featured-product]');if(step&&homeProducts.length){homeIndex=(homeIndex+Number(step.dataset.featuredStep)+homeProducts.length)%homeProducts.length;homePaused=true;paintHome()}if(pause){homePaused=!homePaused;paintHome()}if(buy){pendingProduct=buy.dataset.featuredProduct;if(data?.products.some(p=>p.id===pendingProduct&&p.shop_store_hidden!==true)){selected=pendingProduct;pendingProduct=null;mode='detail'}lastLoad=0;const button=document.createElement('button');button.dataset.go='loja';button.hidden=true;document.body.append(button);button.click();button.remove()}});
 setInterval(()=>{if(document.visibilityState!=='visible'||homePaused||homeProducts.length<2||!document.querySelector('[data-shop-home]')||document.querySelector('[data-shop-home]:focus-within')||document.querySelector('[data-shop-home]:hover')||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;homeIndex=(homeIndex+1)%homeProducts.length;paintHome()},6500);
 let lastMeasuredShopMode=null;
 function showSecureShoppingNotice(account){
  if(!account||context.user?.id!==account||!document.querySelector('[data-shop-root]')||
   typeof HTMLDialogElement==='undefined'||document.querySelector('dialog[open]'))return;
  const key='neo-shop-security-v1:'+account;
  if(shopSecuritySeen.has(key))return;
  try{if(localStorage.getItem(key)==='1')return;}catch{}
  const dialog=document.createElement('dialog');
  dialog.className='card shop-security-dialog';
  dialog.setAttribute('aria-labelledby','shop-security-title');
  dialog.innerHTML=`<form method="dialog"><button class="icon-btn shop-security-close" type="submit" aria-label="Fechar aviso">×</button>
   <img class="shop-security-logo" src="assets/brands/mercadopago.svg" width="112" alt="Mercado Pago">
   <h2 id="shop-security-title">Compre com segurança</h2>
   <p>Suas compras no NeoPep contam com a tecnologia de pagamento do Mercado Pago.</p>
   <dl class="shop-security-points">
    <div><dt><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/></svg>Pagamento protegido</dt><dd>Seus dados financeiros são processados diretamente pelo Mercado Pago.</dd></div>
    <div><dt><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>Privacidade e segurança</dt><dd>O NeoPep não tem acesso aos dados completos do seu cartão.</dd></div>
    <div><dt><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 22s7-3 7-10V6l-7-3-7 3v6c0 7 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/></svg>Proteção ao comprador</dt><dd>Conforme as condições de elegibilidade e as regras do Mercado Pago.</dd></div>
   </dl>
   <button class="primary full" type="submit">Continuar comprando</button></form>`;
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);
  dialog.showModal();
  shopSecuritySeen.add(key);
  try{localStorage.setItem(key,'1');}catch{}
 }
 const shopSecuritySeen=new Set();
 function view(ctx){context=ctx;session(ctx.cloud?ctx.user:null);lastShopRenderKey=shopRenderKey();
 if(ctx.cloud&&['catalog','detail'].includes(mode)&&data&&!pendingProduct&&!paymentReturned)
  requestAnimationFrame(()=>showSecureShoppingNotice(ctx.user?.id));if(mode!==lastMeasuredShopMode&&data&&ctx.cloud){lastMeasuredShopMode=mode;if(mode==='catalog')window.NeoEngagement?.track('product_list_view','loja')}let content;if(!ctx.cloud)content=empty('Entre na sua conta para acessar a loja','O catálogo e o carrinho são vinculados à conta.');else if(!data)content=`<section class="card">${empty('Preparando sua loja',error||'Carregando os produtos disponíveis…')}${button('refresh','Tentar novamente')}</section>`;else content=mode==='bulk'&&data.can_manage?(requestAnimationFrame(()=>mountBulk(document.querySelector('[data-bulk]'))),bulkPage()):mode==='catalog'?catalogue():mode==='detail'?detail():['cart','address','payment'].includes(mode)?checkout():mode==='orders'?orderCards():mode==='manage_orders'?orderCards(true):mode==='manage'?manager():mode==='product'?productForm():mode==='promotions'?window.NeoShopPromotions?.view()||'':settingsForm();return `<section data-shop-root class="shop-page"><button class="text-btn shop-back-home" ${mode==='catalog'?'data-go="inicio"':'data-shop="back"'} aria-label="Voltar">‹ Voltar</button><div class="page-head"><div><span class="eyebrow">SEU ESPAÇO DE COMPRAS</span><h1>Loja NeoPep</h1></div><div class="shop-header-actions">${button('orders','Meus pedidos')}${button('cart',`Carrinho (${cartCount()})`,'','secondary')}${data?.can_manage?button('manage','Gerenciar','','primary'):''}</div></div>${data&&error?`<p class="notice error" role="alert">${e(error)}</p>`:''}<div data-shop-error role="alert"></div>${content}</section>`}
 const activeDetailID=()=>pendingProduct||(mode==='detail'?selected:null);
 async function load(force=false,quiet=false){
  if(!owner||busy||(!force&&data&&Date.now()-lastLoad<30000))return;
  busy=true;
  const token=generation,epoch=visibilityEpoch,targetProduct=activeDetailID();
  const background=quiet&&data&&!pendingProduct&&['catalog','detail'].includes(mode)?{cancelled:false,committed:false,intent:null}:null;
  quietLoad=background;
  const currentRequest=()=>token===generation&&epoch===visibilityEpoch&&targetProduct===activeDetailID()&&!background?.cancelled;
  let committed=false;
  try{
   const result=await rpc('catalog');
   if(!currentRequest())return;
   let detailFailed=false;
   if(targetProduct){
    const index=result.products.findIndex(p=>p.id===targetProduct);
    const catalogProduct=result.products[index];
    let product=null;
    if(catalogProduct?.active!==false&&catalogProduct?.shop_store_hidden!==true){
     try {
      const detail=await rpc('product_detail',{id:targetProduct});
      if(!currentRequest())return;
      if(detail.product?.id===targetProduct&&detail.product.active&&detail.product.shop_store_hidden!==true)product=detail.product;
     }catch{
      detailFailed=true;
     }
    }
    if(!currentRequest())return;
    if(product&&index>=0)result.products[index]=product;
    else if(product)result.products.push(product);
    else if(index>=0){
     if(result.can_manage)result.products[index]={...catalogProduct,shop_store_hidden:true};
     else result.products.splice(index,1);
    }

   }
   await Promise.all(result.products.map(p=>hydratePhotos(p,p.id===targetProduct)));
   if(!currentRequest())return;
   const detailed=targetProduct?result.products.find(p=>p.id===targetProduct&&p.shop_store_hidden!==true&&p.active):null;
   if(detailed)photoIndex=Math.min(photoIndex,Math.max(0,photoPaths(detailed).length-1));
   if(pendingProduct){
    const opened=pendingProduct;
    selected=opened;photoIndex=0;mode='detail';pendingProduct=null;
    if(detailed)window.NeoEngagement?.track('product_detail_view','loja');
   }
   data=result;cart=result.cart||[];committed=true;if(background)background.committed=true;
   if(result.promotions_ready&&cart.length){
    await getQuote();
    if(token!==generation||epoch!==visibilityEpoch)return;
   }
 await Promise.all([readInstallments(),readProductInstallments()]);if(token!==generation||epoch!==visibilityEpoch)return;lastLoad=Date.now();error=detailFailed?'Não foi possível atualizar este produto. Tente novamente.':'';const orderShortcut=new URL(location.href);if(orderShortcut.searchParams.get('meus_pedidos')==='1'){mode='orders';orderShortcut.searchParams.delete('meus_pedidos');history.replaceState(null,'',orderShortcut.href);}const returned=new URL(location.href).searchParams.get('order');if(returned&&/^[a-f0-9-]{36}$/.test(returned)){paymentReturned=true;paymentReturnOrder=returned;orders=await rpc('orders');if(token!==generation||epoch!==visibilityEpoch)return;mode='orders';const current=new URL(location.href);for(const key of ['order','collection_id','collection_status','payment_id','status','external_reference','payment_type','merchant_order_id','preference_id','site_id','processing_mode','merchant_account_id'])current.searchParams.delete(key);history.replaceState(null,'',current.href)}if(mode==='detail'){const current=data.products.find(p=>p.id===selected);if(current){await hydratePhotos(current,true);if(token!==generation||epoch!==visibilityEpoch)return;photoIndex=Math.min(photoIndex,Math.max(0,(current.photos?.length||1)-1));}}if(mode==='orders'||mode==='manage_orders'){orders=await rpc(mode==='manage_orders'?'manage_orders':'orders');if(mode==='orders')await readShopNoticeList();if(token!==generation||epoch!==visibilityEpoch)return}}catch(err){if(token===generation&&epoch===visibilityEpoch&&!background?.cancelled){if(!committed&&targetProduct&&currentRequest()&&data){
     const products=data.can_manage
      ?data.products.map(p=>p.id===targetProduct?{...p,shop_store_hidden:true}:p)
      :data.products.filter(p=>p.id!==targetProduct);
     data={...data,products};
    }error=['PGRST202','42883'].includes(err.code)?'Falta executar a configuração da loja no Supabase.':err.message;}}finally{
    if(token===generation&&!background?.cancelled){
     const intent=background?.intent;
     quietLoad=null;busy=false;
     if(pendingProduct&&pendingProduct!==targetProduct){void load(true,quiet);return;}
     draw(quiet);
     if(intent&&epoch===visibilityEpoch&&intent.mode===mode&&intent.selected===selected){
      const root=document.querySelector('[data-shop-root]');
      if(root===intent.root&&intent.button.isConnected&&!intent.button.disabled){
       report('');intent.button.click();
      }else if(root)report('A loja foi atualizada. Toque novamente na opção desejada.');
     }
    }
   }
 }
 async function getQuote(){const token=generation,payload=address?.state?{state:address.state}:{};let result=await rpc('quote',payload);if(token!==generation)throw Error('A conta mudou.');if(data?.promotions_ready&&!showCheckoutPaymentMethods&&(result.payment_method||data.payment_method||'any')!=='any'){quote=null;await rpc('discount_options',{coupon_code:result.coupon_code??data.coupon_code??'',payment_method:'any'});if(token!==generation)throw Error('A conta mudou.');result=await rpc('quote',payload);if(token!==generation)throw Error('A conta mudou.');if(result.payment_method&&result.payment_method!=='any')throw Error('Não foi possível atualizar a forma de pagamento. Tente novamente.');data.payment_method='any';requestKey='';}quote=result;for(const item of quote.items||[]){const p=data?.products.find(p=>p.id===item.product_id);if(p)p.price_cents=item.unit_price_cents;}if(data?.settings)for(const key of ['shipping_ready','payments_ready','payment_environment','delivery_min','delivery_max','seller_name','seller_document','business_address','support_email','returns_policy'])if(Object.hasOwn(quote,key))data.settings[key]=quote[key];await Promise.all([readInstallments(),readProductInstallments()]);if(token!==generation)throw Error('A conta mudou.');return quote}
 const report=message=>{const target=document.querySelector('[data-shop-error]');if(target)target.textContent=message};
 async function changeCart(id,delta,buy=false){const token=generation;const p=data.products.find(p=>p.id===id);if(!p)throw Error('Produto indisponível.');const next=cart.map(r=>({...r})),row=next.find(r=>r.product_id===id);if(row)row.quantity=buy?Math.max(row.quantity,1):row.quantity+delta;else if(delta>0)next.push({product_id:id,quantity:1});const clean=next.filter(r=>r.quantity>0);if(clean.some(r=>r.quantity>20))throw Error('Limite de 20 unidades por produto.');const result=await rpc('cart',{items:clean});if(token!==generation)throw Error('A conta mudou.');cart=result;if(delta>0)window.NeoEngagement?.track('cart_add','loja');requestKey='';orderID=null;quote=null;if(buy&&!address.state)await loadAddresses();if(data.promotions_ready||buy)await getQuote();if(buy){mode='cart';window.NeoEngagement?.track('checkout_started','loja')}draw()}
 function paymentRedirect(show=true){let overlay=document.querySelector('[data-payment-redirect]');if(!show){overlay?.remove();return}if(overlay)return;overlay=document.createElement('div');overlay.className='shop-payment-redirect';overlay.dataset.paymentRedirect='';overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','paymentRedirectTitle');overlay.innerHTML=`<div class="card shop-payment-redirect-card"><img src="assets/brands/mercadopago.svg" alt=""><p class="eyebrow">PAGAMENTO SEGURO</p><h2 id="paymentRedirectTitle">Redirecionando para o Mercado Pago</h2><p class="sub">Estamos preparando o ambiente seguro para você efetuar o pagamento.</p><div class="shop-payment-progress" role="progressbar" aria-label="Preparando pagamento"><span></span></div><small>Não feche esta tela.</small></div>`;document.body.append(overlay)}
 async function pay(id,renew=false){if(renew&&!newFinancialFeatures)throw Error('Retomada ainda indisponível.');const token=generation;paymentRedirect();await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));try{const result=await window.NeoCloud.shopPayment(id);if(token!==generation)throw Error('A conta mudou.');if(!C.paymentURL(result.payment_url))throw Error('O link de pagamento retornado não é válido.');window.location.assign(result.payment_url)}catch(err){paymentRedirect(false);throw err}}
 async function exportOrders(){const rows=await rpc('export_orders'),quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"',header=['pedido','data','cliente','status','ambiente','produtos','subtotal','desconto','frete','total','nome_entrega','email_entrega','telefone','endereco','cidade','estado','cep','rastreio','link_rastreio','cancelamento'],lines=rows.map(o=>[o.id,o.created_at,o.customer_email,o.status,o.environment,(o.items||[]).map(i=>`${i.name} x ${i.quantity}`).join(' | '),(o.subtotal_cents||0)/100,(o.discount_cents||0)/100,(o.shipping_cents||0)/100,(o.total_cents||0)/100,o.address?.name,o.address?.email,o.address?.phone,`${o.address?.street||''}, ${o.address?.number||''}`,o.address?.city,o.address?.state,o.address?.postal_code,o.tracking,o.tracking_url,o.cancellation_status].map(quote).join(';')),blob=new Blob(['\ufeff'+[header.join(';'),...lines].join('\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='pedidos-neopeptideos-'+new Date().toISOString().slice(0,10)+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 document.addEventListener('click',async event=>{const b=event.target.closest('[data-shop]');if(!b||b.disabled||mediaBusy)return;const action=b.dataset.shop;
 if(busy&&quietLoad&&b.closest('[data-shop-root]')){
  if(!quietLoad.committed){
   // Abandon only the uncommitted background read, never a user mutation.
   quietLoad.cancelled=true;quietLoad=null;busy=false;
  }else{
   // One explicit intent, never replay against a replaced page, account or changed data.
   if(!quietLoad.intent)quietLoad.intent={button:b,root:b.closest('[data-shop-root]'),mode,selected};
   report('Atualizando a loja. Aguarde um instante.');
   return;
  }
 }
 if(busy)return;if(action==='dismiss_onboarding_invite'){const account=window.NeoCloud?.user?.id,returned=orders.find(o=>o.id===paymentReturnOrder);if(account===owner&&mode==='orders'&&paymentReturned&&returned?.status==='paid'){dismissedOnboardingInvites.add(account+':'+returned.id);draw();}return;}if(action==='refresh')return load(true);if(!data)return;if(action==='inventory_backup'){const token=generation;busy=true;b.disabled=true;try{await exportInventoryBackup();}catch(err){if(token===generation)report(err.message||'Não foi possível exportar o backup.');}finally{if(token===generation){busy=false;b.disabled=false;}}return;}if(action==='copy_product_link'){if(data.can_manage&&data.products.some(p=>p.id===b.dataset.id))await copyProductLink(b.dataset.id);return;}if(action==='order_filter'){orderFilter=b.dataset.filter||'all';draw();return;}if(action==='order_environment'){if(!ordersAdmin())return;orderEnvironment=['test','archived'].includes(b.dataset.environment)?b.dataset.environment:'production';orderFilter='all';orderSearch='';if(archiveReady()&&orderEnvironment!=='production'){try{await reloadTestOrders()}catch(err){error=err.message;}}draw();return;}const token=generation;busy=true;b.disabled=true;try{error='';if(mode==='product'&&['back','manage','catalog','orders','cart','settings'].includes(action))clearPhoto();if(action==='gallery'){const index=Number(b.dataset.index),p=data.products.find(p=>p.id===selected);if(Number.isInteger(index)&&index>=0&&index<(p?.photos?.length||0))photoIndex=index;}else if(action==='photo_cover'||action==='photo_remove'){if(!data.can_manage||mode!=='product')throw Error('Sem permissão para gerenciar.');const index=Number(b.dataset.index);if(!Number.isInteger(index)||!productImages[index])throw Error('Foto inválida.');const [image]=productImages.splice(index,1);if(action==='photo_cover')productImages.unshift(image);else if(image.local)URL.revokeObjectURL(image.url);}else if(action==='delete_product'){if(!data.can_manage||!data.shop_extensions?.delete_product)throw Error('Atualize a estrutura da loja no Supabase para excluir produtos.');const p=data.products.find(p=>p.id===b.dataset.id);if(!p)throw Error('Produto indisponível.');if(!window.confirm('Excluir “'+p.name+'” da loja? Ele sairá do catálogo e dos destaques. Os pedidos anteriores serão preservados.'))return;await rpc('delete_product',{id:p.id});if(token!==generation)return;clearPhoto();homeProducts=homeProducts.filter(row=>row.id!==p.id);homeIndex=0;homeLast=0;mode='manage';busy=false;await load(true);}else if(action==='back'){if(mode==='detail')forgetSharedDetail();const wasBulk=mode==='bulk';const wasPromo=mode==='promotions';mode=({detail:'catalog',cart:'catalog',address:'cart',payment:'address',orders:'catalog',manage:'catalog',bulk:'manage',product:'manage',settings:'manage',promotions:'manage',manage_orders:'manage'})[mode]||'catalog';if(wasBulk||wasPromo||visibilityDirty){visibilityDirty=false;setTimeout(()=>{lastLoad=0;void load(true)},0)}}else if(action==='add'||action==='minus'||action==='buy'){await changeCart(b.dataset.id,action==='minus'?-1:1,action==='buy')}else if(action==='promotions'||action==='coupons'){if(!data.can_manage)throw Error('Sem permissão para gerenciar.');mode='promotions';await window.NeoShopPromotions.open({admin:true,products:data.products,onChanged:refreshOfferCatalog},draw,action==='coupons'?'coupons':'automatic');}else if(action==='add_shipping_rule'){preserveSettingsForm();const state=document.querySelector('[data-shipping-state]')?.value,value=document.querySelector('[name=shipping_state_value]')?.value;if(!state)throw Error('Selecione o estado.');const cents=C.cents(value,true);data.settings.shipping_by_state={...(data.settings.shipping_by_state||{}),[state]:cents};}else if(action==='remove_shipping_rule'){preserveSettingsForm();const rules={...(data.settings.shipping_by_state||{})};delete rules[b.dataset.state];data.settings.shipping_by_state=rules;}else if(action==='clear_coupon'){await rpc('discount_options',{coupon_code:'',payment_method:checkoutPaymentMethod(quote?.payment_method)});requestKey='';orderID=null;await getQuote();}else if(action==='remove'){cart=await rpc('cart',{items:cart.filter(r=>r.product_id!==b.dataset.id)});quote=null;orderID=null;requestKey='';if(data.promotions_ready)await getQuote();}else if(action==='detail'){if(selected!==b.dataset.id)forgetSharedDetail();selected=b.dataset.id;photoIndex=0;await hydratePhotos(data.products.find(p=>p.id===selected),true);if(token!==generation)return;mode='detail';window.NeoEngagement?.track('product_detail_view','loja')}else if(action==='category'){category=b.dataset.category;mode='catalog'}else if(action==='duplicate_product'){
   if(!data.shop_extensions?.duplicate_product)throw Error('Duplicação indisponível.');
   const id=b.dataset.id,key=duplicateRequests.get(id)||crypto.randomUUID();
   duplicateRequests.set(id,key);
   const duplicate=await rpc('duplicate_product',{id,request_key:key});
   if(token!==generation)return;
   duplicateRequests.delete(id);
   clearPhoto();product={...duplicate};mode='product';
   data.products.unshift(duplicate);
   await hydratePhotos(product,true);
   if(token!==generation)return;
   productImages=(product.photos||[]).map(image=>({...image}));
  }else if(action==='edit'||action==='new'){if(!data.can_manage)throw Error('Sem permissão para gerenciar.');clearPhoto();product=action==='edit'?{...data.products.find(p=>p.id===b.dataset.id)}:{active:true,stock:0};if(action==='edit'){await hydratePhotos(product,true);if(token!==generation)return;productImages=(product.photos||[]).map(image=>({...image}))}mode='product'}else if(action==='orders'||action==='manage_orders'){orders=await rpc(action==='manage_orders'?'manage_orders':'orders');if(action==='orders')await readShopNoticeList();mode=action;if(action==='manage_orders'){orderEnvironment='production';orderFilter='all';}if(action==='manage_orders')try{localStorage.setItem('neo-shop-orders-seen:'+owner,new Date().toISOString())}catch{}}else if(action==='select_address'){const saved=savedAddresses.find(a=>a.id===b.dataset.id);if(saved)address={...saved};addressEditing=false;addressError=''}else if(action==='edit_address'){const saved=savedAddresses.find(a=>a.id===b.dataset.id);if(saved)address={...saved};addressEditing=true;addressError=''}else if(action==='new_address'){address=freshAddress();addressEditing=true;addressError=''}else if(action==='use_address'){address=C.address(address);await getQuote();mode='payment';window.NeoEngagement?.track('checkout_step_completed','loja')}else if(action==='address'){await loadAddresses();await getQuote();addressEditing=false;mode='address';window.NeoEngagement?.track('checkout_started','loja')}else if(action==='payment'){address=C.address(address);await getQuote();mode='payment';window.NeoEngagement?.track('checkout_step_completed','loja')}else if(action==='shipping_label'){await openShippingLabel(orders.find(o=>o.id===b.dataset.id))}else if(action==='shipping_labels'){await openLabelQueue()}else if(action==='scan_order'){openOrderScanner()}else if(['archive_test','archive_all_tests','restore_test','restore_all_tests'].includes(action)){await changeTestArchive(action.startsWith('restore')?'restore_test_orders':'archive_test_orders',b.dataset.id||null)}else if(action==='export_orders'){await exportOrders()}else if(action==='cancel_order'||action==='request_cancel'){const paid=action==='request_cancel',reason=window.prompt(paid?'Informe o motivo da solicitação de cancelamento:':'Deseja cancelar este pedido? Você pode informar o motivo:','');if(reason===null)return;await rpc('cancel_order',{id:b.dataset.id,reason});orders=await rpc('orders')}else if(action==='cancel_approve'||action==='cancel_reject'){const note=document.querySelector('[data-cancel-note="'+b.dataset.id+'"]')?.value||'';if(!window.confirm(action==='cancel_approve'?'Aprovar esta solicitação? O reembolso ainda deve ser conferido no Mercado Pago.':'Recusar esta solicitação?'))return;await rpc('cancellation_decision',{id:b.dataset.id,decision:action==='cancel_approve'?'approved':'rejected',note});orders=await rpc('manage_orders')}else if(action==='resume'||action==='renew_payment'){orderID=b.dataset.id;if(action==='renew_payment'){if(!window.confirm('Verificar estoque e retomar a compra? O checkout anterior só será substituído se estiver encerrado ou puder ser cancelado sem pagamento.'))return;await pay(orderID,true)}else await pay(orderID)}else if(action==='bulk'){if(data.can_manage)mode='bulk';}else if(action==='manage'){orders=await rpc('manage_orders');mode='manage';if(visibilityDirty){visibilityDirty=false;setTimeout(()=>{lastLoad=0;void load(true)},0)}}else if(action==='cart'){if(!address.state)await loadAddresses();await getQuote();mode='cart'}else if(['catalog','settings'].includes(action)){if(action==='catalog')forgetSharedDetail();mode=action;}}catch(err){if(token===generation)error=err.message}finally{if(token===generation){busy=false;draw()}}});
 document.addEventListener('input',event=>{if(event.target.matches('[data-order-search]')){orderSearch=event.target.value;const position=event.target.selectionStart;draw();const next=document.querySelector('[data-order-search]');next?.focus({preventScroll:true});if(position!==null)next?.setSelectionRange(position,position);return;}const f=event.target.closest('[data-shop-form]');if(f?.dataset.shopForm==='address'){const input=event.target,name=input.name;let value=input.type==='checkbox'?input.checked:input.value;if(name==='phone'){value=formatPhone(value);input.value=value}else if(name==='postal_code'){value=formatCEP(value);input.value=value;clearTimeout(cepTimer);if(digits(value,8).length===8)cepTimer=setTimeout(()=>lookupCEP(value),250)}else if(name==='document_number'){value=address.document_type==='CNPJ'?formatCNPJ(value):formatCPF(value);input.value=value}address[name]=value;addressError='';requestKey=''}if(f?.dataset.shopForm==='product'&&event.target.type!=='file')product[event.target.name]=event.target.type==='checkbox'?event.target.checked:event.target.value;if(event.target.closest('[data-shop-search]')){clearTimeout(searchTimer);const input=event.target;searchTimer=setTimeout(()=>{search=document.querySelector('#shopQuery')?.value||'';sort=document.querySelector('[data-shop-search] select')?.value||'recent';const position=input.selectionStart;draw();const next=document.querySelector('#shopQuery');if(input.name==='q'&&next){next.focus({preventScroll:true});if(position!==null)next.setSelectionRange(position,position)}},180)}});
 document.addEventListener('change',auditInventoryBackup);
 document.addEventListener('click',event=>{
  const button=event.target.closest('[data-private-drafts-open]');
  if(button)void showPrivateCatalogDrafts(button);
  const archive=event.target.closest('[data-documentary-archive-open]');
  if(archive)void showDocumentaryArchive(archive);
 });
 document.addEventListener('change',previewInventoryImport);
 document.addEventListener('click',event=>{
  const control=event.target.closest?.('[data-inventory-preview-open]');
  if(control&&inventoryBackupAllowed()&&mode==='manage'&&!busy)
   control.closest('section')?.querySelector('[data-inventory-backup-file]')?.click();
 });
 document.addEventListener('change',reviewInventoryEligibility);
 document.addEventListener('change',async event=>{if(event.target.matches('[data-shop-form=address] [name=document_type]')){address.document_type=event.target.value;address.document_number='';const documentInput=document.querySelector('[data-shop-form=address] [name=document_number]');if(documentInput){documentInput.value='';documentInput.placeholder=event.target.value==='CNPJ'?'00.000.000/0000-00':'000.000.000-00';documentInput.maxLength=18;}return;}if(event.target.matches('[data-shop-form=address] [name=phone_country]')){address.phone_country=event.target.value;return;}if(event.target.matches('[data-shop-form=discount_options] [name=payment_method]')){if(busy)return;const token=generation;busy=true;try{await rpc('discount_options',{coupon_code:document.querySelector('[data-shop-form=discount_options] [name=coupon_code]')?.value||'',payment_method:checkoutPaymentMethod(event.target.value)});if(token!==generation)return;requestKey='';orderID=null;await getQuote();}catch(err){if(token===generation)error=err.message;}finally{if(token===generation){busy=false;draw();}}return;}if(!event.target.matches('[data-shop-photo]'))return;const files=Array.from(event.target.files||[]);event.target.value='';if(!files.length||busy||mediaBusy)return;const token=generation,request=++mediaVersion,max=data?.shop_extensions?.gallery?6:1;try{if(!data?.can_manage||mode!=='product')throw Error('Sem permissão para gerenciar.');if(productImages.length+files.length>max)throw Error('Use no máximo '+max+' foto(s) por produto. Remova uma foto para adicionar outra.');mediaBusy=true;draw();const clean=[];for(const file of files){clean.push(await context.sanitizePhoto(file));if(token!==generation||request!==mediaVersion)return;}for(const blob of clean)productImages.push({blob,url:URL.createObjectURL(blob),local:true});}catch(err){if(token===generation&&request===mediaVersion)error=err.message;}finally{if(token===generation&&request===mediaVersion){mediaBusy=false;draw()}}});
 document.addEventListener('submit',async event=>{const form=event.target;if(form.matches('[data-shop-search]')){event.preventDefault();return}if(!form.matches('[data-shop-form]'))return;event.preventDefault();if(busy||mediaBusy)return;if(!form.reportValidity()){if(form.dataset.shopForm==='address'){addressError='Preencha os campos obrigatórios destacados para continuar.';const status=form.querySelector('[data-address-error]');if(status)status.textContent=addressError;}return;}const action=form.dataset.shopForm,values=Object.fromEntries(new FormData(form)),token=generation;let failed=false;busy=true;const submit=form.querySelector('button[type=submit],button:not([type])');if(submit)submit.disabled=true;try{error='';if(action==='discount_options'){await rpc('discount_options',{coupon_code:values.coupon_code,payment_method:checkoutPaymentMethod(values.payment_method)});requestKey='';orderID=null;await getQuote();}else if(action==='address'){const clean=C.address(values);address=await window.NeoCloud.shopAddress('save',{...clean,id:address.id||null,label:values.label,is_default:values.is_default==='on'});savedAddresses=await window.NeoCloud.shopAddress('list');addressEditing=false;addressError='';await getQuote();mode='payment';window.NeoEngagement?.track('checkout_step_completed','loja')}else if(action==='pay'){if(!values.accept)throw Error('Confirme os dados da compra.');if(!orderID&&(!quote||checkoutPaymentMethod(quote.payment_method)!==(quote.payment_method||'any')))throw Error('Atualize o carrinho antes de finalizar a compra.');requestKey=requestKey||crypto.randomUUID();if(!orderID){const payload={request_key:requestKey,address,expected_total_cents:quote.total_cents,...(data.promotions_ready?{quote_token:quote.quote_token}:{}),accept_terms:true};const created=await rpc('order',payload);if(token!==generation)return;orderID=created.id;window.NeoEngagement?.track('order_created','loja');cart=[]}await pay(orderID)}else if(action==='product'){if(costRetries.has(product.id))throw Error('Confirme o lançamento pendente em Custos e aquisições antes de salvar o produto.');const price=C.cents(values.price);for(const image of productImages){if(image.blob&&!image.path){const path=await window.NeoCloud.uploadShopPhoto(image.blob);if(token!==generation)return;image.path=path;}}const paths=productImages.map(image=>image.path).filter(Boolean);if(paths.length>1&&!data.shop_extensions?.gallery)throw Error('Atualize a estrutura da loja no Supabase para salvar várias fotos.');await rpc('product',{id:product.id||null,name:values.name,payment_name:values.payment_name,description:values.description,category:values.category,price_cents:price,stock:Number(values.stock),active:values.active==='on',featured:values.featured==='on',photo_path:paths[0]||null,...(data.shop_extensions?.gallery?{photo_paths:paths}:{})});if(token!==generation)return;clearPhoto();homeLast=0;mode='manage';busy=false;await load(true)}else if(action==='settings'){await rpc('settings',{...values,shipping_cents:C.cents(values.shipping,true),shipping_by_state:data.settings.shipping_by_state||{},shipping_ready:values.shipping_ready==='on',delivery_min:Number(values.delivery_min),delivery_max:Number(values.delivery_max)});mode='manage';busy=false;await load(true)}else if(action==='fulfill'){await rpc('fulfill',{id:form.dataset.id,...values});orders=await rpc('manage_orders')}}catch(err){failed=true;if(token===generation){if(action==='pay'&&orderID){try{orders=await rpc('orders');if(token===generation){mode='orders';error='Pedido salvo, mas o pagamento continua pendente. '+err.message;draw()}}catch{report(err.message)}}else if(action==='pay'&&data?.promotions_ready){try{await getQuote()}catch{}error=err.message;draw();}else if(action==='address'){addressError=err.message;draw()}else report(err.message)}}finally{if(token===generation){busy=false;if(submit)submit.disabled=false;if(!failed||action==='pay'||action==='address')draw()}}});
 setInterval(()=>{if(owner&&context.user?.id===owner&&window.NeoCloud.user?.id===owner&&document.visibilityState==='visible'&&document.querySelector('[data-shop-home]'))loadHome(context)},60000);setInterval(async()=>{if(!paymentReturned||mode!=='orders'||busy||document.visibilityState!=='visible')return;const current=orders.find(o=>o.id===paymentReturnOrder);if(current&&!['awaiting_payment','pending'].includes(current.status))return;try{orders=await rpc('orders');draw()}catch{}},5000);
 function postPurchaseInvitation(order,account,onboardingComplete,dismissed){
  if(!account||onboardingComplete!==false||!order||order.status!=='paid'||order.environment!=='production'||dismissed.has(account+':'+order.id))return '';
  return '<section class="card space" data-shop-onboarding-invite aria-label="Convite NeoPep"><span class="eyebrow">SEU ESPAÇO NEOPEP</span><h2>Você ganhou acesso ao aplicativo NeoPep!</h2><p class="sub">Acompanhe sua evolução de peso, medidas e muito mais. Participe da nossa comunidade e tenha acesso a materiais exclusivos.</p><button type="button" class="primary full" data-go="onboarding">Começar minha evolução</button><button type="button" class="text-btn full" data-shop="dismiss_onboarding_invite">Agora não</button></section>';
 }
 const dismissedOnboardingInvites=new Set();
 const renderOrderCards=orderCards;
 orderCards=manage=>{let html=renderOrderCards(manage);if(!manage)html=html.replace(/<button class="secondary space" data-shop="request_cancel" ([^>]*)>Solicitar cancelamento<\/button>/g,(_,attrs)=>`<details class="shop-order-more"><summary aria-label="Mais opções do pedido" title="Mais opções">⋮</summary><div class="shop-order-more-menu"><button class="text-btn" data-shop="request_cancel" ${attrs}>Solicitar cancelamento</button></div></details>`);if(manage){const shell=document.createElement('div');shell.innerHTML=html;const rows=filteredOrders(true);shell.querySelectorAll('.shop-order').forEach((card,index)=>{const order=rows[index];if(!order||['cancelled','expired'].includes(order.status)||order.fulfillment==='delivered'||order.cancellation_status==='approved')return;card.insertAdjacentHTML('beforeend',`<details class="shop-order-more"><summary aria-label="Mais opções do pedido" title="Mais opções">⋮</summary><div class="shop-order-more-menu"><button class="text-btn" data-shop="admin_cancel_order" data-id="${e(order.id)}">Cancelar pedido</button></div></details>`)});html=shell.innerHTML}const standalone=window.matchMedia?.('(display-mode: standalone)').matches||window.navigator.standalone===true;if(manage||!paymentReturned)return html;const account=window.NeoCloud?.user?.id,returned=account&&account===owner?orders.find(o=>o.id===paymentReturnOrder):null;const invite=postPurchaseInvitation(returned,account,window.NeoCloud?.onboardingComplete,dismissedOnboardingInvites);if(invite)return invite+html;if(standalone||!returned)return html;const confirmed=returned.status==='paid'&&returned.environment==='production',testConfirmed=returned.status==='test_paid'&&returned.environment==='test';const title=confirmed?'Pagamento confirmado':testConfirmed?'Pagamento de teste confirmado':'Acompanhe a situação do pagamento';return `<div class="notice shop-payment-browser-return" role="status"><strong>${title}</strong><p>Consulte a situação atual do seu pedido abaixo.</p></div>${html}`};
 let mpConfig=null,mpConfigBusy=false,mpSelected='test';
 function installmentPanel(){if(!newFinancialFeatures)return '';return `<section class="card space"><h3>Consultar parcelamento</h3><p class="sub">Consulta ao Mercado Pago para ${mpSelected==='production'?'Produção':'Teste'}. Informe apenas o BIN (8 primeiros dígitos), nunca o cartão completo ou CVV. As condições são do comprador; a tarifa da loja depende do contrato e prazo de recebimento.</p><form data-shop-installments class="form-grid"><label>Valor da compra (R$)<input name="amount" type="text" inputmode="decimal" placeholder="100,00" required></label><label>BIN (8 dígitos)<input name="bin" inputmode="numeric" maxlength="8" pattern="[0-9]{8}" autocomplete="off" required></label><button class="secondary" type="submit">Consultar taxas</button></form><div data-installments-result role="status" class="space sub"></div></section>`;}
 function installmentSyncPanel(){
  if(!newFinancialFeatures)return '';
  const c=installmentAdmin?.environment===mpSelected?installmentAdmin:null;
  if(!c)return '<section class="card space"><h3>Sincronização de parcelamento</h3><p class="sub">Configuração ainda indisponível neste ambiente.</p></section>';
  const rows=(c.quotes||[]).filter(q=>Date.parse(q.expires_at)>Date.now()).flatMap(q=>(q.rows||[]).map(r=>({...r,amount_cents:q.amount_cents}))),last=c.last_success?new Date(c.last_success).toLocaleString('pt-BR'):'Ainda não sincronizado';
  const labels={not_synced:'Aguardando primeira atualização',success:'Atualizado',partial:'Atualização parcial',rate_limited:'Limite da API · aguarde',unsupported:'Consulta indisponível',provider_error:'Falha no provedor',configuration_pending:'Credencial pendente',running:'Sincronizando',no_options:'Sem opções',no_products:'Sem produtos'};
  return `<section class="card space"><h3>Taxas de parcelamento · Mercado Pago</h3><p class="sub">Cotações reais por valor · Visa/Mastercard. Atualização automática padrão 24h; valores finais sujeitos ao emissor e ao checkout.</p><form data-shop-installment-config class="space"><label><input type="checkbox" name="show" ${c.show_enabled?'checked':''}> Exibir parcelamento nos produtos</label><label><input type="checkbox" name="auto" ${c.auto_enabled?'checked':''}> Sincronização automática</label><label>Frequência<select name="hours">${[6,12,24].map(h=>'<option value="'+h+'" '+(c.frequency_hours===h?'selected':'')+'>'+h+' horas</option>').join('')}</select></label><button type="submit" class="secondary" ${installmentAdminBusy?'disabled':''}>Salvar</button></form><p>Última atualização: ${e(last)}</p><p class="sub">${e(labels[c.last_result]||c.last_result||'')} ${e(installmentAdminMessage)}</p><div class="shop-admin-actions"><button type="button" class="primary" data-installment-sync ${installmentAdminBusy||!c.configured?'disabled':''}>Sincronizar agora</button><button type="button" class="secondary" data-installment-verify ${installmentAdminBusy||!rows.length?'disabled':''}>${c.checkout_verified?'Suspender exibição':'Confirmar conferência no checkout'}</button></div><p class="sub">${c.checkout_verified?'Exibição de valores habilitada.':'Confira as condições no checkout antes de liberar valores na vitrine.'}</p>${rows.length?'<div class="shop-installment-table"><table><thead><tr><th>Valor</th><th>Bandeira</th><th>Parcelas</th><th>Taxa</th><th>Total</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+e(C.money(r.amount_cents))+'</td><td>'+e(r.method==='visa'?'Visa':'Mastercard')+'</td><td>'+e(r.installments)+'x</td><td>'+e(Number(r.buyer_rate).toLocaleString('pt-BR'))+'%</td><td>'+e(C.money(r.total_cents))+'</td></tr>').join('')+'</tbody></table></div>':'<p class="sub">As cotações por valor serão preenchidas após sincronizar.</p>'}</section>`;
 }
 async function readInstallmentAdmin(){if(!newFinancialFeatures)return;const token=generation,env=mpSelected;try{const c=await window.NeoCloud.shopInstallments('status',{environment:env});if(token===generation&&env===mpSelected)installmentAdmin=c;}catch{if(token===generation&&env===mpSelected)installmentAdmin=null;}}
 async function changeInstallmentAdmin(action,payload={}){
  if(!newFinancialFeatures)return;
  if(installmentAdminBusy||!data?.can_manage)return;installmentAdminBusy=true;const token=generation,env=mpSelected;installmentAdminMessage='';draw();
  try{if(action==='sync'){const r=await window.NeoCloud.shopPaymentIntegration('installment_sync',{environment:env});if(token===generation&&env===mpSelected)installmentAdminMessage=r.status==='cooldown'?'Aguarde o intervalo de segurança de 30 minutos.':r.status==='busy'?'Já existe uma sincronização em execução.':'Consulta concluída: '+r.status;}
   else await window.NeoCloud.shopInstallments(action,{environment:env,...payload});
   if(token!==generation||env!==mpSelected)return;await readInstallmentAdmin();await readInstallments();
  }catch(err){if(token===generation&&env===mpSelected)installmentAdminMessage=err.message||'Falha na consulta.';}
  finally{if(token===generation){installmentAdminBusy=false;draw();}}
 }
 document.addEventListener('submit',event=>{const f=event.target;if(!f.matches('[data-shop-installment-config]'))return;event.preventDefault();event.stopImmediatePropagation();void changeInstallmentAdmin('save',{show_enabled:f.elements.show.checked,auto_enabled:f.elements.auto.checked,frequency_hours:Number(f.elements.hours.value)});},true);
 document.addEventListener('click',event=>{if(event.target.closest('[data-installment-sync]'))void changeInstallmentAdmin('sync');if(event.target.closest('[data-installment-verify]')){const enable=!installmentAdmin?.checkout_verified;if(!enable||window.confirm('Você conferiu as condições no checkout hospedado do Mercado Pago para esta conta? A disponibilidade ainda varia por cartão.'))void changeInstallmentAdmin('verify',{confirmed:enable});}});

 let feeSnapshot=null,feeBusy=false,feeSyncMessage='';
 async function readFeeSnapshot(sync=false){
  if(feeBusy||!data?.can_manage)return;
  const token=generation,environment=mpSelected;
  feeBusy=true;feeSyncMessage='';
  try{
   if(sync){const response=await window.NeoCloud.shopPaymentIntegration('seller_fees_sync',{environment});if(token===generation&&environment===mpSelected)feeSyncMessage=response.status==='cooldown'?'A sincronização diária já foi executada.':response.status==='busy'?'Consulta em andamento.':'Consulta concluída: '+(response.status||'indisponível');}
   const result=await window.NeoCloud.shopPaymentIntegration('seller_fees_status',{environment});
   if(token===generation&&environment===mpSelected)feeSnapshot={environment,result};
  }catch{if(token===generation&&environment===mpSelected)feeSnapshot={environment,result:{status:'unavailable',rows:[]}};}
  finally{feeBusy=false;if(sync&&token===generation)draw();}
 }
 function observedFeesPanel(){
  const snapshot=feeSnapshot?.environment===mpSelected?feeSnapshot.result:null;
  if(!data?.can_manage||!snapshot)return '';
  const labels={not_installed:'Sincronização ainda não instalada',unavailable:'Dados indisponíveis',not_synced:'Aguardando sincronização',success:'Sincronização concluída',partial:'Cobertura parcial',no_evidence:'Sem vendas elegíveis na amostra',disabled:'Sincronização desativada',provider_error:'Falha na consulta ao Mercado Pago'};
  const rows=Array.isArray(snapshot.rows)?snapshot.rows:[];
  return `<section class="card space"><h3>Tarifas observadas</h3><p>${e(labels[snapshot.status]||snapshot.status||'Indisponível')}${snapshot.last_success?' · '+e(new Date(snapshot.last_success).toLocaleString('pt-BR')):''}</p>
   <p class="sub">Amostra de vendas conciliadas na API do Mercado Pago. Atualização diária. As tarifas de vendas futuras podem variar.</p>
   ${snapshot.enabled?'<button type="button" class="secondary" data-shop-sync-fees>Atualizar tarifas</button>':''}<p class="sub" role="status">${e(feeSyncMessage)}</p>
   ${rows.length?'<div class="table-wrap"><table><thead><tr><th>Modalidade</th><th>Vendas</th><th>Bruto</th><th>Processamento</th><th>Parcelamento do vendedor</th><th>Líquido</th></tr></thead><tbody>'+
   rows.map(row=>'<tr><td>'+e(row.method)+' · '+e(row.installments)+'x</td><td>'+e(row.samples)+'</td><td>'+e(C.money(Number(row.gross_cents)))+'</td><td>'+e(C.money(Number(row.processing_cents)))+'</td><td>'+e(C.money(Number(row.financing_cents)))+'</td><td>'+e(C.money(Number(row.net_cents)))+'</td></tr>').join('')+'</tbody></table></div>':''}</section>`;
 }
 let generalInstallments=null;
 async function readGeneralInstallments(){
  const token=generation;
  try{
   const next=await window.NeoCloud.shopProductInstallments('general_read');
   if(token===generation)generalInstallments=next;
  }catch{if(token===generation)generalInstallments=null;}
 }
 function generalInstallmentPanel(){
  const row=generalInstallments;
  if(!row||row.environment!==mpSelected||!data?.can_manage)return '';
  const policies=[['default','Seguir Mercado Pago'],['buyer','Juros por conta do comprador'],['seller','Sem juros · custo da loja']];
  return `<section class="card space"><h3>Regra geral de parcelamento</h3>
   <p class="sub">Configuração preparatória. O checkout só aplica condições homologadas.</p>
   <form data-general-installments class="space">
   <label>Condição<select name="policy">${policies.map(([key,label])=>`<option value="${key}" ${row.policy===key?'selected':''}>${label}</option>`).join('')}</select></label>
   <label>Máximo total de parcelas<input type="number" name="max" min="1" max="18" step="1" value="${e(row.max_installments??12)}"></label>
   <label>Máximo de parcelas sem juros<input type="number" name="free" min="2" max="12" step="1" value="${e(Math.max(2,row.free_installments??1))}"></label>
   <button class="secondary" type="submit">Salvar regra geral</button>
   <p role="status" data-general-installments-status></p></form></section>`;
 }
 function paymentSettingsPanel(){const root=mpConfig||{},active=root.active_environment||root.environment||data.settings.payment_environment||'test',c=root.environments?.[mpSelected]||(root.environment===mpSelected?root:{}),webhook=root.webhook_url||new URL('/functions/v1/mercadopago-webhook',window.NEO_CONFIG.supabaseUrl).href,saved=c.configured?' <span class="tag">✓ Salvo</span>':'';return `<section class="card space"><div class="between"><div><h2>Pagamento · Mercado Pago</h2><p class="sub">Teste e Produção ficam salvos separadamente. Somente o ambiente ativo recebe novas compras.</p></div><span class="tag">Ativo: ${active==='production'?'Produção':'Teste'}</span></div><div class="segmented shop-payment-environments" role="tablist"><button type="button" data-payment-environment="test" class="${mpSelected==='test'?'active':''}" aria-selected="${mpSelected==='test'}">Teste</button><button type="button" data-payment-environment="production" class="${mpSelected==='production'?'active':''}" aria-selected="${mpSelected==='production'}">Produção</button></div><form data-shop-payment-form class="space"><input type="hidden" name="environment" value="${mpSelected}"><label>Access Token${saved}<input name="access_token" type="password" autocomplete="new-password" placeholder="${c.configured?'Salvo · deixe vazio para manter':'Cole o Access Token deste ambiente'}"></label><label>Assinatura secreta do webhook${saved}<input name="webhook_secret" type="password" autocomplete="new-password" placeholder="${c.configured?'Salva · deixe vazio para manter':'Cole a assinatura secreta deste ambiente'}"></label><label>URL de notificação<input data-shop-webhook-url readonly value="${e(webhook)}"></label><button type="button" class="secondary" data-shop-copy-webhook>Copiar URL do webhook</button><p class="notice">${c.validated_at?'Conexão validada · conta '+e(c.collector_id):c.configured?'Credenciais salvas. Teste esta conexão antes de ativar.':'Cadastre as credenciais de '+(mpSelected==='production'?'Produção':'Teste')+'.'}</p><div class="shop-admin-actions"><button class="secondary" ${mpConfigBusy?'disabled':''}>Salvar credenciais</button><button type="button" class="secondary" data-shop-payment-test ${!c.configured||mpConfigBusy?'disabled':''}>Testar conexão</button><button type="button" class="primary" data-shop-payment-activate ${!c.validated_at||active===mpSelected||mpConfigBusy?'disabled':''}>${active===mpSelected?'Ambiente ativo':'Ativar '+(mpSelected==='production'?'Produção':'Teste')}</button></div></form></section>`+installmentSyncPanel()+installmentPanel()+shopNoticePanel()+observedFeesPanel()+generalInstallmentPanel()}
 const deliverySettingsForm=settingsForm;settingsForm=()=>deliverySettingsForm().replace(/<p class="notice">Mercado Pago:[\s\S]*?<\/p>/,'');
 async function loadPaymentSettings(){if(mpConfigBusy)return;mpConfigBusy=true;try{const first=!mpConfig;mpConfig=await window.NeoCloud.shopPaymentIntegration('status');if(first)mpSelected=mpConfig.active_environment||mpConfig.environment||mpSelected;await Promise.all([readInstallmentAdmin(),readShopNoticeSettings(),readFeeSnapshot(),readGeneralInstallments()])}catch(err){error=err.message}finally{mpConfigBusy=false;draw()}}
 document.addEventListener('click',event=>{if(event.target.closest('[data-shop=settings]'))setTimeout(loadPaymentSettings);const environment=event.target.closest('[data-payment-environment]');if(environment&&!mpConfigBusy){mpSelected=environment.dataset.paymentEnvironment;installmentAdmin=null;draw();void readInstallmentAdmin().then(()=>draw());return}const copy=event.target.closest('[data-shop-copy-webhook]');if(copy){const input=document.querySelector('[data-shop-webhook-url]');navigator.clipboard?.writeText(input?.value||'').then(()=>{copy.textContent='URL copiada'});return}const activate=event.target.closest('[data-shop-payment-activate]');if(activate&&!mpConfigBusy){mpConfigBusy=true;window.NeoCloud.shopPaymentIntegration('activate',{environment:mpSelected}).then(()=>{error=(mpSelected==='production'?'Produção':'Teste')+' ativado para novas compras.';return load(true)}).then(()=>{mpConfigBusy=false;return loadPaymentSettings()}).catch(err=>{error=err.message;mpConfigBusy=false;draw()});return}const test=event.target.closest('[data-shop-payment-test]');if(!test||mpConfigBusy)return;mpConfigBusy=true;test.disabled=true;window.NeoCloud.shopPaymentIntegration('test',{environment:mpSelected}).then(()=>{error='Conexão '+(mpSelected==='production'?'de Produção':'de Teste')+' validada.';mpConfigBusy=false;return loadPaymentSettings()}).catch(err=>{error=err.message;mpConfigBusy=false;draw()})});
 document.addEventListener('submit',async event=>{
  const form=event.target;if(!form.matches('[data-shop-installments]'))return;event.preventDefault();event.stopImmediatePropagation();
  if(!newFinancialFeatures||!data?.can_manage||!form.reportValidity())return;
  const result=form.parentElement.querySelector('[data-installments-result]'),values=Object.fromEntries(new FormData(form)),token=generation,env=mpSelected,submit=form.querySelector('button');
  if(submit.disabled)return;submit.disabled=true;result.textContent='Consultando Mercado Pago…';
  try{const cents=C.cents(values.amount);if(!Number.isSafeInteger(cents)||cents<=0)throw Error('Informe um valor válido.');
   const response=await window.NeoCloud.shopPaymentIntegration('installments',{environment:env,amount_cents:cents,bin:values.bin});
   if(token!==generation||env!==mpSelected||!form.isConnected)return;
   form.elements.bin.value='';const rows=Array.isArray(response?.rows)?response.rows:[];
   result.innerHTML=rows.length?'<p>Consulta em '+e(new Date(response.observed_at).toLocaleString('pt-BR'))+'</p><div style="overflow-x:auto"><table><thead><tr><th>Parcelas</th><th>Cartão / emissor</th><th>Juros</th><th>Parcela</th><th>Total</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+e(r.installments)+'×</td><td>'+e(r.method)+' '+e(r.issuer)+'</td><td>'+e(r.buyer_rate)+'%</td><td>'+e(C.money(r.installment_cents))+'</td><td>'+e(C.money(r.total_cents))+'</td></tr>').join('')+'</tbody></table></div>':'Nenhuma opção retornada. Confira o cartão e o valor.';
  }catch(err){if(token===generation&&env===mpSelected&&form.isConnected){form.elements.bin.value='';result.textContent=err.message||'Consulta indisponível.';}}finally{if(form.isConnected)submit.disabled=false;}
 },true);
 document.addEventListener('submit',event=>{const form=event.target;if(!form.matches('[data-shop-payment-form]'))return;event.preventDefault();event.stopImmediatePropagation();if(mpConfigBusy||!form.reportValidity())return;const values=Object.fromEntries(new FormData(form));mpConfigBusy=true;window.NeoCloud.shopPaymentIntegration('save',values).then(()=>{error='Credenciais salvas. Agora teste a conexão.';mpConfigBusy=false;return loadPaymentSettings()}).catch(err=>{error=err.message;mpConfigBusy=false;draw()})},true);
 document.addEventListener('click',async event=>{const button=event.target.closest('[data-shop="admin_cancel_order"]');if(!button)return;event.preventDefault();event.stopImmediatePropagation();if(busy||!data?.can_manage)return;const reason=window.prompt('Informe o motivo do cancelamento deste pedido:','Cancelado pela loja');if(reason===null)return;if(!window.confirm('Confirmar o cancelamento? Se o pedido estiver pago, o reembolso deverá ser conferido no Mercado Pago.'))return;busy=true;button.disabled=true;try{await rpc('admin_cancel_order',{id:button.dataset.id,reason});orders=await rpc('manage_orders');error='Pedido cancelado pela loja. Confira o reembolso quando houver pagamento.'}catch(err){error=err.message}finally{busy=false;draw()}},true);
 function forgetSharedDetail(){
  const state=history.state;
  if(!state?.neoShopProduct)return;
  const next={...state};
  delete next.neoShopProduct;
  history.replaceState(next,'',location.href);
 }
 function openCampaignProduct(id,user){
  session(user);
  pendingProduct=id;lastLoad=0;
 }
 setInterval(()=>{
  if(owner&&document.visibilityState==='visible'&&document.querySelector('[data-installment-amount]'))
   void readInstallments().then(paintInstallmentSlots);
 },60000);
 document.addEventListener('click',event=>{if(event.target.closest('[data-shop-sync-fees]')&&data?.can_manage)void readFeeSnapshot(true);});
 document.addEventListener('submit',async event=>{
  const form=event.target;
  if(!form.matches('[data-general-installments]'))return;
  event.preventDefault();
  if(!data?.can_manage||generalInstallments?.environment!==mpSelected)return;
  const button=form.querySelector('button'),status=form.querySelector('[data-general-installments-status]');
  if(button.disabled)return;
  const token=generation,environment=mpSelected,policy=form.elements.policy.value;
  const max_installments=policy==='default'?null:Number(form.elements.max.value);
  const free_installments=policy==='seller'?Number(form.elements.free.value):1;
  if(max_installments!==null&&(!Number.isInteger(max_installments)||max_installments<1||max_installments>18||free_installments>max_installments)||
     policy==='seller'&&(!Number.isInteger(free_installments)||free_installments<2||free_installments>12)){
   status.textContent='Confira o máximo total e a faixa sem juros.';return;
  }
  button.disabled=true;
  try{
   const result=await window.NeoCloud.shopProductInstallments('general_save',{policy,max_installments,free_installments});
   if(token===generation&&environment===mpSelected){generalInstallments=result;status.textContent='Regra salva. Checkout permanece no modo homologado.';}
  }catch(error){if(token===generation)status.textContent=error.message||'Não foi possível salvar.';}
  finally{button.disabled=false;}
 });
 function openCatalog(){pendingProduct=null;forgetSharedDetail();lastMeasuredShopMode=null;mode='catalog';selected=null;error='';addressError='';}
 function openManageOrders(){mode='manage_orders';orderEnvironment='production';orderFilter='all';lastLoad=0;orders=[]}
 function openOrders(){mode='orders';lastLoad=0;orders=[];load(true)}
 return {view,load,session,home,loadHome,openCampaignProduct,openCatalog,openOrders,openManageOrders};
})();
