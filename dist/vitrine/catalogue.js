/* The public route reads only the server-approved informational projection. */
(function(){
 'use strict';
 const root=document.querySelector('#content');
 const config=window.NEO_CONFIG;
 const renderer=window.NeoShop.storefront;
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
 const esc=window.NeoCore.escape;
 let generation=0,request,products=[],search='',category='',target=null;

 function destination(){
  const link=new URL(location.href);
  const id=link.searchParams.get('produto');
  return id===null?null:uuid.test(id)?id.toLowerCase():false;
 }

 function shell(content,detail){
  const signIn=detail?'/?produto='+encodeURIComponent(detail.id)+'&vitrine=1#loja':'/neo/?vitrine=1#bemvindo';
  const options=Object.entries({system:'Sistema',light:'Claro',dark:'Escuro'}).map(([value,label])=>
   `<option value="${value}" ${window.NeoAppearance.value===value?'selected':''}>${label}</option>`).join('');
  root.innerHTML=`<section class="shop-page"><header class="page-head"><div><span class="eyebrow">VITRINE</span><h1 class="brand"><img src="../assets/logo-neopep.png" width="36" height="36" alt="">Loja NeoPep</h1></div>
   <label>Tema<select data-public-theme>${options}</select></label></header>
   <div class="shop-header-actions"><a class="secondary" href="${esc(signIn)}">Entrar na conta</a>
   <a class="secondary" href="/?meus_pedidos=1&amp;vitrine=1#loja">Acompanhar pedidos</a></div>${content}</section>`;
 }

 function draw(){
  const detail=target?products.find(item=>item.id===target):undefined;
  const content=target===null?renderer.catalogue({products,search,category,informational:true}):
   renderer.detail(detail,0,true);
  shell(content,detail);
 }

 async function load(){
  request?.abort();
  const token=++generation;
  target=destination();
  products=[];
  if(config?.publicStoreEnabled!==true||!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.supabaseUrl||'')||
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
   const response=await fetch(config.supabaseUrl+'/rest/v1/rpc/neo_public_shop_information',{
    method:'POST',headers:{apikey:config.supabasePublishableKey,'Content-Type':'application/json'},
    body:JSON.stringify({p_id:target}),cache:'no-store',signal
   });
   if(!response.ok)throw Error();
   const data=await response.json();
   if(!Array.isArray(data.items)||data.items.length>100)throw Error();
   if(token!==generation)return;
   products=data.items.filter(row=>row&&uuid.test(row.id||'')&&typeof row.name==='string'&&
    typeof row.description==='string'&&typeof row.category==='string'&&(!target||row.id===target))
    .map(({id,name,description,category})=>({id,name,description,category,active:true}));
   draw();
  }catch{
   if(token===generation)shell('<p role="status">Não foi possível consultar a vitrine.</p><button type="button" class="secondary" data-public-retry>Tentar novamente</button>');
  }finally{clearTimeout(timer);}
 }

 function navigate(id){
  const link=new URL(location.href);
  link.search='';
  if(id)link.searchParams.set('produto',id);
  link.hash='';
  history.pushState(null,'',link);
  void load();
 }

 root.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button)return;
  const action=button.dataset.shop;
  if(!action&&!button.hasAttribute('data-public-retry'))return;
  event.stopPropagation();
  if(button.hasAttribute('data-public-retry'))void load();
  else if(action==='catalog')navigate(null);
  else if(action==='detail'&&products.some(row=>row.id===button.dataset.id))navigate(button.dataset.id);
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
