const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const shop=fs.readFileSync('dist/shop.js','utf8'),cloud=fs.readFileSync('src/cloud.js','utf8');
test('produção preserva byte a byte o cliente publicado, fora do adaptador financeiro isolado',()=>{
 const timeout="client.rpc('neo_shop_installments_v1',{p_action:'read',p_payload:payload}).abortSignal(AbortSignal.timeout(6000))";
 assert.ok(cloud.includes(timeout));
 // A única exceção adicional é o adaptador de campanhas auditado. A comparação
 // byte a byte do cliente anterior e todas as verificações financeiras permanecem.
 const campaignAdapter=" async campaignDraftArt(path,jpeg){\n  const sdk=need(),version=identityVersion,owner=user?.id;\n  if(!owner||!path.startsWith(owner+'/'))throw Error('Arte privada indisponível.');\n  const bucket=sdk.storage.from('neo-campaign-draft-art');\n  let value;\n  if(jpeg){\n   const uploaded=await bucket.upload(path,jpeg,{contentType:'image/jpeg',upsert:false});\n   if(uploaded.error&&String(uploaded.error.statusCode)==='409'){\n    // A previous upload may have succeeded before the editor got its response.\n    const existing=ok(await bucket.download(path));\n    const expected=new Uint8Array(await jpeg.arrayBuffer());\n    const actual=new Uint8Array(await existing.arrayBuffer());\n    if(expected.length!==actual.length||!expected.every((byte,index)=>byte===actual[index]))\n     throw Error('Já existe uma arte diferente nesse caminho.');\n    value=path;\n   }else value=ok(uploaded).path;\n  }else value=ok(await bucket.createSignedUrl(path,120)).signedUrl;\n  if(version!==identityVersion||user?.id!==owner)throw Error('A conta mudou.');\n  return value;\n },\n async campaignProductPublicationCheck(editorId,revision){\n  const version=identityVersion;\n  const result=ok(await need().rpc('neo_campaign_product_publication_check_v1',{p_editor:editorId,p_revision:revision}));\n  if(version!==identityVersion)throw Error('A conta mudou.');\n  return result;\n },\n async campaignProductRevision(action,data={}){\n  const version=identityVersion;\n  const result=ok(await need().rpc('neo_campaign_product_revision_v1',{p_action:action,p_data:data}));\n  if(version!==identityVersion)throw Error('A conta mudou.');\n  return result;\n },\n async campaignProductDraft(action,data={}){const connection=need(),account=user?.id,version=identityVersion;if(!account)throw Error('Sessão administrativa obrigatória.');const result=await connection.rpc('neo_campaign_product_draft_v1',{p_action:action,p_data:data});if(version!==identityVersion||user?.id!==account)throw Error('A conta mudou.');return ok(result);},\n";
 assert.equal(cloud.split(campaignAdapter).length,2,'adaptador de campanhas deve ocorrer exatamente uma vez');
 const preserved=cloud.replace(campaignAdapter,'').replace(timeout,timeout.split('.abortSignal')[0]).replace(/ \/\/ BEGIN isolated installment demand adapter\n[\s\S]*? \/\/ END isolated installment demand adapter\n/,'');
 const blob=crypto.createHash('sha1').update('blob '+Buffer.byteLength(preserved)+'\0').update(preserved).digest('hex');
 assert.equal(blob,'ee5814f0042b77a78d73e0ae2a13676ca27430d2');
 assert.match(shop,/const newFinancialFeatures=false;/);
 assert.match(shop,/policy\?\.enabled&&/);
 for(const name of ['readInstallmentAdmin','changeInstallmentAdmin','installmentPanel','installmentSyncPanel']){
  const i=shop.indexOf('function '+name+'(');assert.ok(i>=0,name);assert.ok(shop.slice(i,i+220).includes('if(!newFinancialFeatures)return'),name);
 }
 assert.match(shop,/if\(renew&&!newFinancialFeatures\)throw Error/);
 assert.match(shop,/window\.NeoCloud\.shopPayment\(id\)/);
 assert.match(shop,/newFinancialFeatures&&manage&&o\.status==='awaiting_payment'/);
 assert.match(shop,/newFinancialFeatures&&!manage&&o\.status==='expired'/);
});
test('adaptador administrativo existente permanece isolado',()=>{const a=cloud.slice(cloud.indexOf('// BEGIN isolated administrative quote adapter'),cloud.indexOf('// END isolated administrative quote adapter'));assert.match(a,/shop-installment-admin/);assert.match(a,/payload.environment!=='production'/);assert.doesNotMatch(a,/mercadopago-create|mercadopago-webhook|shopPaymentIntegration/);});
test('cotação sob demanda e avisos usam apenas endpoints próprios',()=>{const block=cloud.split('// BEGIN isolated installment demand adapter')[1].split('// END isolated installment demand adapter')[0];assert.match(block,/invoke\('shop-integrations'/);assert.match(block,/action:'installment_demand'/);assert.match(block,/neo_shop_customer_notices_v1/);assert.match(block,/neo_shop_product_installments_v1/);assert.doesNotMatch(block,/mercadopago-create|mercadopago-webhook|shopPayment\(/);});
