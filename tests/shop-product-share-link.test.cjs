'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const shop=fs.readFileSync(require('node:path').join(__dirname,'../dist/shop.js'),'utf8'),app=fs.readFileSync(require('node:path').join(__dirname,'../src/app.js'),'utf8');
test('copy full canonical product link',()=>{const fn=shop.match(/function productShareURL\(id\)\{[^\n]+\}/)[0];const id='12345678-1234-1234-1234-123456789abc';const url=vm.runInNewContext(fn+'; productShareURL(id)',{id,encodeURIComponent});assert.equal(url,'https://app.neopep.com.br/?produto='+id+'#loja');assert.ok(shop.includes('productLinkButton(p)'));assert.ok(shop.includes('productLinkButton(product)'));assert.ok(shop.includes('navigator.clipboard.writeText(url)'));});
test('shared product destination persists through login and uses existing authorized detail flow',()=>{const code=app.match(/function pendingShopProduct\(\)\{[^\n]+\}/)[0],id='12345678-1234-1234-1234-123456789abc',store=new Map();const ctx={URL,location:{href:'https://app.neopep.com.br/?produto='+id+'#loja'},validSharedMaterial:v=>/^[a-f0-9-]{36}$/i.test(v||''),sessionStorage:{setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k)}};assert.equal(vm.runInNewContext(code+';pendingShopProduct()',ctx),id);ctx.location.href='https://app.neopep.com.br/';assert.equal(vm.runInNewContext(code+';pendingShopProduct()',ctx),id);assert.match(app,/openCampaignProduct\?\.\(product,Cloud.user\);\s*clearShopDestination\(\);\s*history\.replaceState\([^\n]+\);\s*return go\('loja'\)/);assert.ok(app.includes("url.searchParams.delete('produto')"));});

test('histórico restaura o destino da mesma conta e ignora destino de outra conta',()=>{
 const code=app.slice(app.indexOf('function sharedProductHistory()'),app.indexOf('function commercialShop()'));
 const product='12345678-1234-1234-1234-123456789abc';
 const ctx={history:{state:{neoShopProduct:{product,account:'comprador'}}},Cloud:{user:{id:'comprador'}},pendingShopProduct:()=>'',commercialAuthCallback:false,validSharedMaterial:v=>v===product};
 const restore=()=>vm.runInNewContext(code+';accountShopProduct()',ctx);
 assert.equal(restore(),product);
 ctx.Cloud.user={id:'outra-conta'};
 assert.equal(restore(),'');
 ctx.Cloud.user=null;
 assert.equal(restore(),'');
});
