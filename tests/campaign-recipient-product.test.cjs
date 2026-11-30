const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const source=fs.readFileSync('src/app.js','utf8');
const project=new Function(source.slice(source.indexOf('function campaignRecipientProduct('),source.indexOf('function renderCampaignBlocks('))+'return campaignRecipientProduct')();
const id='00000000-0000-4000-8000-000000000001';
const product={id,name:'Guia fictício',active:true,stock:2,price_cents:1000,photo_path:'a.jpg',photo_paths:['b.jpg']};
const block={ref:id,product_version:1,product_media:[
 {source:'gallery',path:'b.jpg'},{source:'custom',path:'private.jpg'},
 {source:'gallery',path:'external.jpg'},{source:'gallery',path:'a.jpg'},{source:'gallery',path:'b.jpg'}
]};
test('recipient catalog controls visibility and the order of authorized gallery images',()=>{
 assert.equal(project({products:[]},block),null);
 for(const patch of [{stock:0},{active:false},{shop_store_hidden:true}])
  assert.equal(project({products:[{...product,...patch}]},block),null);
 assert.deepEqual(project({products:[product]},block),{id,name:product.name,price:1000,sale:null,paths:['b.jpg','a.jpg']});
});
test('recipient sees current prices and only an applicable, unexpired offer',()=>{
 const offer={price_cents:800,original_price_cents:1000,valid_until:'2099-12-31T00:00:00Z'};
 assert.equal(project({products:[{...product,offer}]},block).sale,800);
 assert.equal(project({products:[{...product,offer,price_cents:1100}]},block).sale,null);
 assert.equal(project({products:[{...product,offer:{...offer,valid_until:'2000-01-01T00:00:00Z'}}]},block).sale,null);
});

test('renderer shares the catalog request and never signs a denied product photo',async()=>{
 const {document}=require('linkedom').parseHTML('<dialog open><main data-campaign-blocks></main></dialog>');
 const dialog=document.querySelector('dialog');
 dialog.open=true;
 const requested=[];
 let catalogCalls=0;
 const cloud={user:{id:'fixture'},shop:async()=>{catalogCalls++;return {products:[product]};},
  shopPhotoURL:async path=>{requested.push(path);return 'https://fixture.example/'+path;}};
 const render=new Function('document','Cloud',source.slice(source.indexOf('function campaignRecipientProduct('),
  source.indexOf('// A campanha de homologação usa apenas a caixa interna'))+'return renderCampaignBlocks')(document,cloud);
 render(dialog,[{...block,type:'product_draft',text:'Legenda autorizada'},
  {...block,type:'product_draft',ref:'00000000-0000-4000-8000-000000000002',text:'Legenda privada'}],'fixture');
 await new Promise(setImmediate);
 assert.equal(catalogCalls,1);
 assert.deepEqual(requested,['b.jpg','a.jpg']);
 assert.match(dialog.textContent,/Legenda autorizada/);
 assert.match(dialog.textContent,/Produto indisponível/);
 assert.doesNotMatch(dialog.textContent,/Legenda privada/);
});
