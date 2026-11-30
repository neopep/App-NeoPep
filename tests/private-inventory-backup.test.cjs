'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const C=require('../dist/shop-core.js');
const example={id:'fixture-1',name:'Caderno fictício',category:'Papelaria',description:'Exemplo',price_cents:2000,stock:2,active:false,photo_url:'https://private.invalid/sign',secret:'fixture-secret',customer_email:'x@example.test'};
test('private backup includes inactive rows, keeps integer values and excludes unrelated private fields',()=>{
 const s=C.inventorySnapshot([example,{...example,id:'fixture-2',active:true}]);
 assert.equal(s.records.length,2);
 assert.equal(s.records[0].active,false);
 assert.equal(s.records[0].stock,2);
 assert.equal(s.records[0].price_cents,2000);
 assert.deepEqual(Object.keys(s.records[0]),['id','name','category','description','price_cents','stock','active']);
 assert.deepEqual(C.inspectInventorySnapshot(JSON.stringify(s)),{count:2});
});
test('backup validation rejects malformed documents, duplicate IDs and invalid inventory values',()=>{
 for(const value of ['not json','{}',JSON.stringify({format:'neopep.private-inventory.v1',records:[{...example,stock:-1}]}),JSON.stringify({format:'neopep.private-inventory.v1',records:[example,example]})])assert.throws(()=>C.inspectInventorySnapshot(value));
 assert.throws(()=>C.inspectInventorySnapshot(' '.repeat(C.snapshotMaxBytes+1)));
 assert.deepEqual(C.inspectInventorySnapshot(JSON.stringify(C.inventorySnapshot([]))),{count:0});
});
test('manager backup is read only, limited to a current admin session and does not import records',()=>{
 const shop=fs.readFileSync('dist/shop.js','utf8');
 const section=shop.slice(shop.indexOf(' function inventoryBackupAllowed()'),shop.indexOf(' function manager()'));
 assert.match(section,/window\.NeoCloud\?\.admin===true&&window\.NeoCloud\?\.user\?\.id===owner/);
 assert.match(section,/token===generation&&inventoryBackupAllowed\(\)/);
 assert.match(section,/Nenhum produto foi importado ou alterado/);
 assert.doesNotMatch(section,/\brpc\(|\.shop\(|\.fetch\(|localStorage|sessionStorage|\.upload\(/);
});

test('V2 intake verifies images and classifies existing and new fictional educational items',async()=>{
 const id='11111111-0000-4000-8000-000000000001';
 const next='11111111-0000-4000-8000-000000000002';
 const path='fixture/card.jpg';
 const item={...example,id,category:'Material educativo',description:'Exercícios fictícios de escrita.',
  featured:false,payment_name:'Caderno fictício',photo_paths:[path],photo_path:path};
 const meta={records:[item,{...item,id:next,name:'Guia fictício'}],
  visibility_rules:[{product_id:id,mode:'allowlist'},{product_id:next,mode:'blocklist'}],
  visibility_members:[],promotions:[{id:'promotion-fixture'}],acquisitions:[],costs:[],fx_rates:[],
  files:[{path,exists:true,size:3}],installments:[]};
 const archive=await C.createCatalogArchive(async()=>meta,async()=>new Blob(['abc'],{type:'image/jpeg'}),()=>true);
 const live={...meta,records:[item],visibility_rules:meta.visibility_rules.slice(0,1)};
 const result=await C.previewCatalogImport(JSON.stringify(archive),async()=>live,()=>true);
 assert.deepEqual(result.counts,{new:1,existing:1,duplicate:0,invalid:0,pending:2});
 assert.equal(result.checked.images,1);
 assert.deepEqual(result.rows.map(row=>[row.id,row.state,row.visibility,row.photos]),
  [[id,'existing','allowlist',1],[next,'new','blocklist',1]]);
 assert.deepEqual(result.supplemental,{promotions:1,visibilityRules:2,installmentData:true});
 assert.equal(result.rows[0].secret,undefined);
 const damaged={...archive,images:archive.images.map(image=>({...image,sha256:'0'.repeat(64)}))};
 await assert.rejects(C.previewCatalogImport(JSON.stringify(damaged),async()=>assert.fail('live called'),()=>true),/Integridade/);
 const invalid={...archive,metadata:{...meta,records:[item,item,{...item,id:next,stock:-1}]}};
 const rejected=await C.previewCatalogImport(JSON.stringify(invalid),async()=>assert.fail('live called'),()=>true);
 assert.equal(rejected.checked,null);
 assert.deepEqual(rejected.counts,{new:0,existing:0,duplicate:2,invalid:1,pending:0});
 await assert.rejects(C.previewCatalogImport(JSON.stringify(C.inventorySnapshot([])),async()=>live,()=>true),/V2/);
});


test('backup privado inicia recolhido e mantém a seção interna e ações originais',()=>{
 const assert=require('node:assert/strict'),source=require('node:fs').readFileSync('dist/shop.js','utf8');
 const start=source.indexOf('function inventoryBackupControls()'),end=source.indexOf('async function exportInventoryBackup()',start);
 const render=new Function('inventoryBackupAllowed','button',source.slice(start,end)+';return inventoryBackupControls;');
 const html=render(()=>true,()=>'<button data-shop="inventory_backup">Exportar</button>')();
 const {document}=require('linkedom').parseHTML('<html><body>'+html+'</body></html>');
 const fold=document.querySelector('.shop-backup-fold');assert.ok(fold);assert.equal(fold.hasAttribute('open'),false);assert.equal(fold.querySelector('summary').textContent,'Backup privado de produtos');
 for(const selector of ['[data-shop=inventory_backup]','[data-inventory-preview-open]','[data-private-drafts-open]','[data-documentary-archive-open]','[data-inventory-backup-file]','[data-inventory-backup-status]','[data-inventory-review-results]','[data-private-catalog-drafts]','[data-documentary-archive-results]'])assert.ok(fold.querySelector('section').querySelector(selector),selector);
 assert.equal(render(()=>false,()=>{throw Error('unauthorized')})(),'');
});
