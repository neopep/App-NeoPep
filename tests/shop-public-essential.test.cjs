'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {parseHTML} = require('linkedom');

const first = '11111111-0000-4000-8000-000000000001';
const second = '11111111-0000-4000-8000-000000000002';
const restricted = '11111111-0000-4000-8000-000000000003';
const closed = '11111111-0000-4000-8000-000000000004';
const product = {id:first, name:'Caderno pautado', description:'<script>alert(1)</script>',
 category:'Papelaria', price_cents:1800, active:true, available:true, publicEligible:true, restricted:false,
 photos:['/tests/fixtures/shop-public/caderno.jpg','https://externo.example/caderno.jpg','/private/caderno.jpg','/tests/fixtures/shop-public/capa.jpg'],
 offer:{price_cents:1500,valid_until:'2099-01-01'},cost_cents:99999, supplier:'Fornecedor privado'};
const data = [product,
 {...product,id:second,name:'Caneca',category:'Casa',available:false,offer:null},
 {...product,id:restricted,name:'Item privado',restricted:true},
 {...product,id:closed,name:'Item desativado',active:false}];

function boot(url='http://localhost/?loja=1#loja'){
 const {window} = parseHTML('<html><body><main></main></body></html>');
 const {document} = window;
 const root = document.querySelector('main');
 const storage = new Map();
 const localStorage = {getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)};
 const location = new URL(url);
 const history = {pushState:(_state,_title,next)=>location.href=String(next)};
 const navigator = {userAgent:'Android Chrome/130'};
 window.matchMedia=()=>({matches:false,addEventListener(){}});
 window.NeoCore=require('../dist/core.js');
 window.NeoShopCore=require('../dist/shop-core.js');
 window.NeoCloud={shop(){throw new Error('A prévia não deve chamar a loja interna');}};
 const sandbox = vm.createContext({window,document,navigator,location,history,URL,localStorage,
  sessionStorage:{getItem:()=>null},Event:window.Event,setInterval:()=>0});
 for(const file of ['dist/appearance.js','dist/shop.js','tests/fixtures/shop-public/shop-public.js']){
  vm.runInContext(fs.readFileSync(file,'utf8'),sandbox);
 }
 let transitions=0;
 const account={id:'synthetic',commercialComplete:true,onboardingComplete:false};
 const options = {rows:data,register:async()=>account,readAccount:async()=>account,
  openApp:id=>{assert.equal(id,account.id);transitions++;}};
 return {window,document,root,location,storage,install:window.NeoInstall,shop:window.NeoPublicShop,
  mount:(overrides={})=>window.NeoPublicShop.mount(root,{...options,...overrides}),
  click:selector=>root.querySelector(selector).dispatchEvent(new window.Event('click',{bubbles:true})),
  transitions:()=>transitions};
}

test('public routes preserve the existing product URL and validate context independently',()=>{
 const b=boot();
 assert.equal(b.shop.route(new URL('http://localhost/?produto='+first+'#loja')).product,first);
 for(const path of ['/?produto=qualquer#loja','/?loja=1#perfil','/?loja=1&produto=#loja','/?loja=2#loja']){
  assert.equal(b.shop.route(new URL(path,b.location)),null);
 }
 assert.equal(b.shop.context(null),'visitor');
 assert.equal(b.shop.context({id:'synthetic',onboardingComplete:false,commercialComplete:true}),'commercial');
 assert.equal(b.shop.context({id:'synthetic',onboardingComplete:true,commercialComplete:true}),'app');
 assert.equal(b.shop.context({id:'synthetic',onboardingComplete:false}),'app');
 assert.equal(b.mount({account:{id:'synthetic',onboardingComplete:true}}),null);
 assert.equal(boot('https://app.neopep.com.br/?loja=1#loja').mount(),null);
});

test('synthetic browsing reuses catalogue, offers and gallery while excluding ineligible products',()=>{
 const b=boot();
 const close=b.mount();
 assert.equal(b.root.querySelectorAll('.shop-product').length,2);
 assert.match(b.root.textContent,/OFERTA/);
 assert.doesNotMatch(b.root.innerHTML,/Item privado|Item desativado|Fornecedor privado|99999|externo\.example/);
 b.click('[data-category="Casa"]');
 assert.equal(b.root.querySelectorAll('.shop-product').length,1);
 b.click('[data-category=""]');
 b.click('[data-shop=detail][data-id="'+first+'"]');
 assert.equal(b.location.search,'?produto='+first);
 assert.equal(b.root.querySelectorAll('.shop-gallery-thumb').length,2);
 b.click('[data-index="1"]');
 assert.equal(b.root.querySelector('.shop-detail-photo img').getAttribute('src'),'/tests/fixtures/shop-public/capa.jpg');
 assert.equal(b.root.querySelector('script'),null);
 b.click('[data-shop=buy]');
 assert.match(b.root.querySelector('[role=status]').textContent,/desativadas/);
 b.location.href='http://localhost/?produto='+restricted+'#loja';
 b.window.dispatchEvent(new b.window.Event('popstate'));
 assert.match(b.root.textContent,/Produto indisponível/);
 assert.doesNotMatch(b.root.textContent,/Item privado/);
 b.click('[data-shop=catalog]');
 assert.equal(b.location.search,'?loja=1');
 close();
 assert.equal(b.root.textContent,'');
});


test('preview remains outside production and does not request catalog from the internal API',()=>{
 const html=fs.readFileSync('dist/index.html','utf8');
 const sw=fs.readFileSync('dist/sw.js','utf8');
 assert.doesNotMatch(html,/shop-public\.js|fixtures\/shop-public/);
 assert.doesNotMatch(sw,/shop-public\.js|fixtures\/shop-public/);
 assert.equal(fs.existsSync('dist/shop-public.js'),false);
 const b=boot('https://app.neopep.com.br/?produto='+first+'#loja');
 assert.equal(b.mount(),null);
 assert.equal(b.root.textContent,'');
});
