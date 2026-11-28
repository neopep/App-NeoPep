const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('configuração preparatória separa limite total de limite sem juros, sem liberar checkout',()=>{
 const sql=fs.readFileSync('release/pendencias-campanhas-20261127/shop-installment-general-v2.candidate.sql','utf8');
 assert.match(sql,/n<=mx/);assert.match(sql,/shop_installment_configured_v2/);assert.match(sql,/x\.policy='default'/);assert.match(sql,/'enabled',false/);assert.match(sql,/Existing policy gate must remain disabled/);
 assert.match(sql,/revoke all on neo_private\.shop_installment_general_v2 from public,anon,authenticated,service_role/);
 const admin=fs.readFileSync('dist/admin/admin.js','utf8'),shop=fs.readFileSync('dist/shop.js','utf8');
 assert.match(admin,/general_save/);assert.match(admin,/max_installments:policy\.value==='default'\?null:Number\(max\.value\)/);
 assert.match(shop,/max_installments:policy\.value==='default'\?null:Number\(max\.value\)/);
 assert.match(shop,/Regra geral: /);assert.match(shop,/Configuração preparatória/);
});
