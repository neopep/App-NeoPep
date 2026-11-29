/* The public route reads only the server-approved informational projection. */
(function(){
 'use strict';
 const root=document.querySelector('#content');
 const config=window.NEO_CONFIG;
 const renderer=window.NeoShop.storefront;
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
 const demo=new URL(location.href).searchParams.get('demo')==='1'&&['localhost','127.0.0.1','app.neopep.com.br'].includes(location.hostname);
 const localCheckout=demo&&['localhost','127.0.0.1'].includes(location.hostname);
 const commercialCatalogue=!demo&&config?.publicCommercialCatalogueEnabled===true;
 const handoff=commercialCatalogue&&config.commercialCheckoutEnabled===true&&config.publicStoreEnabled===true;
 const cart=new Set();
 const fixtures=[
  {id:'90200000-0000-4000-8000-000000000001',name:'Caderno fictício',category:'Papelaria',description:'Caderno pautado de demonstração.',price_cents:1600,stock:1,active:true},
  {id:'90200000-0000-4000-8000-000000000002',name:'Curso fictício de desenho',category:'Cursos',description:'Material educacional de demonstração.',price_cents:2800,stock:1,active:true}
 ];
 const esc=window.NeoCore.escape;
 let generation=0,request,products=[],search='',category='',target=null,photoIndex=0;

 function destination(){
  const link=new URL(location.href);
  const id=link.searchParams.get('produto');
  return id===null?null:uuid.test(id)?id.toLowerCase():false;
 }

 function shell(content,detail){
  const options=Object.entries({system:'Sistema',light:'Claro',dark:'Escuro'}).map(([value,label])=>
   `<option value="${value}" ${window.NeoAppearance.value===value?'selected':''}>${label}</option>`).join('');
  root.innerHTML=`<section class="shop-page"><header class="page-head"><div><span class="eyebrow">SEU ESPAÇO DE COMPRAS</span><h1 class="brand"><img src="../assets/logo-neopep.png" width="36" height="36" alt="">Loja NeoPep</h1></div>
   <label>Tema<select data-public-theme>${options}</select></label></header>
   ${demo?'<p role="status">DEMONSTRAÇÃO — somente itens fictícios, sem vendas e sem acesso ao catálogo real.</p>':''}${content}${!demo&&detail?`<a class="secondary" href="${esc(renderer.productShareURL(detail.id))}">Link direto do produto</a><button class="secondary" type="button" data-public-share>Compartilhar produto</button><p role="status" data-public-share-status></p>`:''}</section>`;
 }

 function visitorCart(){
  if(!localCheckout||!cart.size)return '';
  const selected=fixtures.filter(item=>cart.has(item.id));
  const total=selected.reduce((amount,item)=>amount+item.price_cents,0);
  return `<aside class="card shop-summary"><h2>Carrinho de demonstração</h2>
   <ul>${selected.map(item=>`<li>${esc(item.name)} · ${window.NeoShopCore.money(item.price_cents)}
    <button class="secondary" type="button" data-demo-remove="${item.id}">Remover</button></li>`).join('')}</ul>
   <strong>Total fictício: ${window.NeoShopCore.money(total)}</strong></aside>`;
 }

 function draw(){
  const detail=target?products.find(item=>item.id===target):undefined;
  const content=target===null?renderer.catalogue({products,search,category,informational:!(localCheckout||handoff),priceOnly:commercialCatalogue}):
   renderer.detail(detail,photoIndex,!(localCheckout||handoff),commercialCatalogue);
  shell(content+visitorCart(),detail);
 }

 function readProjection(name,id,signal){
  return fetch(config.supabaseUrl+'/rest/v1/rpc/'+name,{
   method:'POST',headers:{apikey:config.supabasePublishableKey,'Content-Type':'application/json'},
   body:JSON.stringify({p_id:id}),cache:'no-store',signal
  });
 }
 async function loadGallery(detail,token,signal){
  const response=await readProjection('neo_public_educational_gallery_v1',detail.id,signal);
  if(!response.ok)return;
  const images=await response.json();
  if(token!==generation||!Array.isArray(images)||images.length>6)return;
  detail.photos=images.filter(value=>typeof value==='string'&&value.length<=262144&&
   /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value)).map(value=>({url:'data:image/jpeg;base64,'+value}));
  draw();
 }
 async function load(){
  request?.abort();
  const token=++generation;
  target=destination();
  photoIndex=0;
  products=[];
  if(demo){products=fixtures;draw();return;}
  if(config?.publicEducationalDisplayEnabled!==true||!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.supabaseUrl||'')||
     !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.supabasePublishableKey||'')){
   return shell('<p role="status">Vitrine indisponível.</p>');
  }
  if(target===false)return shell('<p role="status">Item indisponível.</p><a href="./">Ver vitrine</a>');
  request=new AbortController();
  const signal=request.signal;
  const activeRequest=request;
  const timer=setTimeout(()=>activeRequest.abort(),8000);
  shell('<p role="status">Consultando a vitrine…</p>');
  try{
   const endpoint=commercialCatalogue?'neo_public_commercial_catalogue_v1':'neo_public_educational_display_v1';
   const response=await readProjection(endpoint,target,signal);
   if(!response.ok)throw Error();
   const data=await response.json();
   if(!Array.isArray(data.items)||data.items.length>100)throw Error();
   if(token!==generation)return;
   products=data.items.filter(row=>row&&uuid.test(row.id||'')&&typeof row.name==='string'&&
    typeof row.description==='string'&&typeof row.category==='string'&&(!target||row.id===target))
    .filter(row=>!commercialCatalogue||(Number.isSafeInteger(row.price_cents)&&row.price_cents>0&&typeof row.available==='boolean'))
    .map(({id,name,description,category,price_cents,available,offer})=>({id,name,description,category,active:true,
     ...(commercialCatalogue?{price_cents,stock:available?1:0,offer}:{})}));
   draw();
   if(config.publicEducationalGalleryEnabled===true&&target&&products.length)
    await loadGallery(products[0],token,signal).catch(()=>{});
  }catch{
   if(token===generation)shell('<p role="status">Não foi possível consultar a vitrine.</p><button type="button" class="secondary" data-public-retry>Tentar novamente</button>');
  }finally{clearTimeout(timer);}
 }

 function navigate(id){
  const link=new URL(location.href);
  link.search='';
  if(demo)link.searchParams.set('demo','1');
  if(id)link.searchParams.set('produto',id);
  link.hash='';
  history.pushState(null,'',link);
  void load();
 }

 root.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button)return;
  const action=button.dataset.shop;
  if(handoff&&['add','buy'].includes(action)&&products.some(item=>item.id===button.dataset.id&&item.stock>0)){
   event.stopPropagation();
   location.assign('/?compra='+encodeURIComponent(button.dataset.id)+'&vitrine=1#bemvindo');
   return;
  }
  if(localCheckout&&button.dataset.demoRemove){cart.delete(button.dataset.demoRemove);draw();return;}
  if(localCheckout&&['add','buy'].includes(action)&&fixtures.some(item=>item.id===button.dataset.id)){
   event.stopPropagation();cart.add(button.dataset.id);draw();
   root.querySelector('.shop-summary')?.scrollIntoView?.({block:'nearest'});return;
  }
  if(button.hasAttribute('data-public-share')){
   const status=root.querySelector('[data-public-share-status]');
   const detail=products.find(item=>item.id===target);
   if(!detail)return;
   const url=renderer.productShareURL(detail.id);
   Promise.resolve().then(()=>{
    if(window.navigator?.share)return window.navigator.share({url});
    return window.navigator?.clipboard?.writeText(url).then(()=>{status.textContent='Link copiado.';});
   }).catch(()=>{status.textContent='Use o link direto para compartilhar.';});
   return;
  }
  if(!action&&!button.hasAttribute('data-public-retry'))return;
  event.stopPropagation();
  if(button.hasAttribute('data-public-retry'))void load();
  else if(action==='catalog')navigate(null);
  else if(action==='detail'&&products.some(row=>row.id===button.dataset.id))navigate(button.dataset.id);
  else if(action==='gallery'){photoIndex=Number(button.dataset.index);draw();root.querySelector('[data-shop=gallery][aria-pressed=true]')?.focus();}
  else if(action==='category'){category=button.dataset.category;draw();}
 });
 root.addEventListener('submit',event=>{
  if(!event.target.matches('[data-shop-search]'))return;
  event.preventDefault();
  event.stopPropagation();
  search=event.target.querySelector('[name=q]').value.slice(0,120);
  draw();
 });
 root.addEventListener('change',event=>{
  if(event.target.matches('[data-public-theme]'))window.NeoAppearance.save(event.target.value);
 });
 window.addEventListener('popstate',load);
 void load();
})();
