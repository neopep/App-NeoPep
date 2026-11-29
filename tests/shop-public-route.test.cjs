'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {parseHTML}=require('linkedom');
const id='11111111-0000-4000-8000-000000000001';

function setup({enabled=true,commercial=false,url='https://example.test/vitrine/',rows,images=[]}={}){
 const {window}=parseHTML('<html><body><main id="content"></main></body></html>');
 const location=new URL(url);
 const calls=[];
 window.NeoCore=require('../dist/core.js');
 window.NeoShopCore=require('../dist/shop-core.js');
 window.NeoAppearance={value:'system',save(){}};
 window.NEO_CONFIG={publicCommercialCatalogueEnabled:commercial,publicEducationalGalleryEnabled:true,publicEducationalDisplayEnabled:enabled,supabaseUrl:'https://fixture.supabase.co',supabasePublishableKey:'sb_publishable_fixture'};
 window.NeoCloud={shop(){assert.fail('Internal shop called');}};
 const context=vm.createContext({window,document:window.document,location,URL,AbortController,setTimeout,clearTimeout,setInterval:()=>0,
  history:{pushState(_a,_b,dest){location.href=String(dest);}},
  fetch:async(route,options)=>{
   calls.push({route,options});
   const target=JSON.parse(options.body).p_id;
   if(route.endsWith('neo_public_educational_gallery_v1'))return {ok:true,json:async()=>images};
   return {ok:true,json:async()=>({items:rows??[{id,name:'Caderno fictício',description:'Papel pautado.',category:'Papelaria',
    stock:999,price_cents:900,photo_path:'private/path'}].filter(row=>!target||row.id===target)})};
  }});
 for(const script of ['shop.js','vitrine/catalogue.js'])vm.runInContext(fs.readFileSync('dist/'+script,'utf8'),context);
 return {window,root:window.document.querySelector('main'),location,calls};
}
const tick=()=>new Promise(setImmediate);

test('public route reads only the approved projection and preserves direct product navigation',async()=>{
 const s=setup();
 await tick();
 assert.equal(s.calls.length,1);
 assert.match(s.calls[0].route,/neo_public_educational_display_v1$/);
 assert.equal(s.calls[0].options.cache,'no-store');
 assert.match(s.root.textContent,/Caderno fictício/);
 assert.doesNotMatch(s.root.innerHTML,/private\/path|data-shop="buy"|data-shop="add"|shop-price/);
 s.root.querySelector('[data-shop=detail]').click();
 await tick();
 assert.equal(s.location.search,'?produto='+id);
 assert.match(s.root.textContent,/Papel pautado/);
});

test('disabled configuration, invalid IDs and invisible products fail closed',async()=>{
 for(const options of [{enabled:false},{url:'https://example.test/vitrine/?produto=inválido'}]){
  const s=setup(options);
  await tick();
  assert.equal(s.calls.length,0);
  assert.match(s.root.textContent,/indisponível/);
 }
 const hidden=setup({url:'https://example.test/vitrine/?produto='+id,rows:[]});
 await tick();
 assert.equal(hidden.calls.length,1);
 assert.match(hidden.root.textContent,/Produto indisponível/);
});

test('a same-tab login callback restores the orders shortcut without a payment claim',async()=>{
 const app=fs.readFileSync('src/app.js','utf8');
 const helpers=app.slice(app.indexOf('function pendingShopOrders(){'),app.indexOf('async function go('));
 const location=new URL('https://example.test/?meus_pedidos=1&vitrine=1#loja');
 const saved=new Map([['neo-shop-destination',id]]);
 const calls=[];
 const context=vm.createContext({URL,location,Cloud:{user:{id}},
  history:{replaceState(_a,_b,href){location.href=href;}},
  sessionStorage:{setItem:(k,v)=>saved.set(k,v),getItem:k=>saved.get(k),removeItem:k=>saved.delete(k)},
  go:async page=>calls.push(page)});
 assert.equal(vm.runInContext(helpers+'\npendingShopOrders()',context),true);
 location.href='https://example.test/neo/?code=fixture';
 await vm.runInContext('openAccountDestination(false)',context);
 assert.deepEqual(calls,['loja']);
 assert.equal(location.searchParams.get('meus_pedidos'),'1');
 assert.equal(location.searchParams.get('status'),null);
 assert.equal(saved.size,0);
});


test('a verified detail displays only JPEG projections from its own gallery RPC',async()=>{
 const s=setup({url:'https://example.test/vitrine/?produto='+id,
  images:['/9j//w==','https://example.test/private.png','/9j/AA==']});
 await tick();
 assert.equal(s.calls[1].options.cache,'no-store');
 assert.equal(JSON.parse(s.calls[1].options.body).p_id,id);
 assert.equal(s.root.querySelectorAll('button[data-shop=gallery]').length,2);
 assert.doesNotMatch(s.root.innerHTML,/private.png/);
 s.root.querySelector('button[data-index="1"]').click();
 assert.equal(s.root.querySelector('.shop-detail-photo img').getAttribute('src'),'data:image/jpeg;base64,/9j/AA==');
});

test('commercial payment return survives reauthentication and carries no payment result',async()=>{
 const app=fs.readFileSync('src/app.js','utf8');
 const helpers=app.slice(app.indexOf('const validSharedMaterial='),app.indexOf('async function go('));
 const location=new URL('https://example.test/neo/?order='+id+'&vitrine=1#loja');
 const saved=new Map(),calls=[];
 const context=vm.createContext({URL,location,window:{NEO_CONFIG:{commercialCheckoutEnabled:true}},
  Cloud:{user:{id}},history:{replaceState(_a,_b,href){location.href=href;}},
  sessionStorage:{setItem:(k,v)=>saved.set(k,v),getItem:k=>saved.get(k),removeItem:k=>saved.delete(k)},
  go:async page=>calls.push(page)});
 assert.equal(vm.runInContext(helpers+'\npendingCommercialReturn()',context),id);
 location.href='https://example.test/neo/?code=fixture';
 await vm.runInContext('openAccountDestination(false)',context);
 assert.deepEqual(calls,['loja']);
 assert.equal(location.searchParams.get('order'),id);
 assert.equal(location.searchParams.get('result'),null);
 assert.equal(saved.size,0);
});

test('educational gallery requires an approved projection and closed grants',async()=>{
 const {PGlite}=require('@electric-sql/pglite');
 const db=new PGlite();
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create function public.neo_public_educational_display_v1(p_id uuid) returns jsonb
   language sql as $$select case when p_id='${id}' then '{"items":[{}]}'::jsonb else '{"items":[]}'::jsonb end$$;
   create function public.neo_public_shop_gallery(uuid) returns jsonb
   language sql as $$select '["/9j/AA=="]'::jsonb$$;
   revoke execute on function public.neo_public_shop_gallery(uuid) from public;
  `);
  await db.exec(fs.readFileSync('release/public-store/educational-gallery-v1.candidate.sql','utf8'));
  const read=async value=>(await db.query('select public.neo_public_educational_gallery_v1($1) images',[value])).rows[0].images;
  await db.exec('set role anon');
  await assert.rejects(read(id),/permission denied/);
  await db.exec('reset role; grant execute on function public.neo_public_educational_gallery_v1(uuid) to anon; set role anon');
  assert.deepEqual(await read(id),['/9j/AA==']);
  assert.deepEqual(await read('11111111-0000-4000-8000-000000000002'),[]);
  assert.deepEqual(await read(null),[]);
  await assert.rejects(db.query('select public.neo_public_shop_gallery($1)',[id]),/permission denied/);
 }finally{await db.close();}
});

test('local synthetic visitor can add and remove a product without a network call',async()=>{
 const s=setup({url:'http://localhost/vitrine/?demo=1'});
 await tick();
 s.root.querySelector('[data-shop=add]').click();
 assert.match(s.root.textContent,/Carrinho de demonstração/);
 s.root.querySelector('[data-demo-remove]').click();
 assert.doesNotMatch(s.root.textContent,/Carrinho de demonstração/);
 assert.equal(s.calls.length,0);
});

test('commercial catalogue requests approved prices and ignores malformed price rows',async()=>{
 const good={id,name:'Caderno fictício',description:'Pautado',category:'Papelaria',price_cents:1500,available:true,offer:{original_price_cents:1500,price_cents:1200}};
 const s=setup({commercial:true,rows:[good,{...good,id:'11111111-0000-4000-8000-000000000002',name:'Preço inválido',price_cents:-1}]});
 await tick();
 assert.match(s.calls[0].route,/neo_public_commercial_catalogue_v1$/);
 assert.match(s.root.textContent,/15,00/);
 assert.match(s.root.textContent,/12,00/);
 assert.doesNotMatch(s.root.textContent,/Preço inválido|Vitrine informativa/);
 s.root.querySelector('[data-shop=detail]').click();
 await tick();
 assert.match(s.root.textContent,/15,00/);
 assert.match(s.root.textContent,/12,00/);
 assert.equal(s.root.querySelector('[data-shop=buy]'),null);
 assert.equal(s.root.querySelector('a[href^="https://app.neopep.com.br/?produto="]').getAttribute('href'),'https://app.neopep.com.br/?produto='+id+'#loja');
});

test('canonical product link opens public detail only for an approved visitor',async()=>{
 const app=fs.readFileSync('src/app.js','utf8');
 const fn=app.slice(app.indexOf('async function openPublicSharedProduct()'),app.indexOf('let startupRecovery=null;'));
 const redirects=[],Cloud={user:null};
 let approved=true;
 const location={href:'https://app.neopep.com.br/?produto='+id+'#loja',replace:href=>redirects.push(href)};
 const window={NEO_CONFIG:{publicCommercialCatalogueEnabled:true,publicEducationalDisplayEnabled:true,
  supabaseUrl:'https://fixture.supabase.co',supabasePublishableKey:'sb_publishable_fixture'}};
 const context=vm.createContext({window,Cloud,location,URL,AbortSignal,validSharedMaterial:input=>input===id,
  fetch:async()=>({ok:true,json:async()=>({items:approved?[{id}]:[]})})});
 vm.runInContext(fn,context);
 assert.equal(await vm.runInContext('openPublicSharedProduct()',context),true);
 assert.deepEqual(redirects,['/vitrine/?produto='+id]);
 approved=false;
 assert.equal(await vm.runInContext('openPublicSharedProduct()',context),false);
 Cloud.user={id:'signed-in'};
 approved=true;
 assert.equal(await vm.runInContext('openPublicSharedProduct()',context),false);
});
