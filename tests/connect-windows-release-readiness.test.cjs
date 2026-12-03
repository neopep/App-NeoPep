const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const editor=fs.readFileSync('dist/admin/campaign-editor.js','utf8');
const {whatsappReadiness,whatsappDiagnosticError}=new Function(
 editor.slice(editor.indexOf(' function whatsappReadiness('),editor.indexOf(' const operationLabels='))+
 'return {whatsappReadiness,whatsappDiagnosticError};'
)();
test('diagnóstico do editor separa conexão, autorização, sincronização, versão e servidor',()=>{
 const gate={whatsapp_rich:{enabled:true,ready:false},devices:[{ready:true,version:'0.2.37'}]};
 assert.match(whatsappReadiness(gate,[{state:'eligible'}]),/0.2.37.*compatibilidade/);
 assert.match(whatsappReadiness(gate,[{state:'disconnected'}]),/desconectado/);
 assert.match(whatsappReadiness(gate,[{state:'stale'}]),/grupos atualizados/);
 assert.match(whatsappReadiness({whatsapp_rich:{diagnosticError:'authorization'}},[]),/autorização/);
 assert.match(whatsappReadiness({whatsapp_rich:{diagnosticError:'server'}},[]),/servidor indisponível/);
 assert.equal(whatsappReadiness({whatsapp_rich:{ready:true}},[]),'');
 assert.equal(whatsappDiagnosticError({code:'42501'}),'authorization');
 assert.equal(whatsappDiagnosticError({code:'57014'}),'server');
});

test('preflight exige versão explícita em todos os contratos e confirmação separada de álbum',()=>{
 const {contracts,checkCompatibility}=require('../scripts/check-connect-release-compat.cjs');
 const definitions=Object.fromEntries(Object.entries(contracts).map(([signature,count])=>
  [signature,Array(count).fill("d.version in ('0.2.36','0.2.37')").join(' and ')]));
 const ready={definitions,album:{version:'0.2.37',allowed:true}};
 assert.deepEqual(checkCompatibility('0.2.37',ready),[]);
 assert.equal(checkCompatibility('0.2.38',ready).length,10);
 assert.equal(checkCompatibility('0.2.37',{...ready,album:{version:'0.2.37',allowed:false}}).length,1);
 const signature=Object.keys(contracts)[0];
 assert.equal(checkCompatibility('0.2.37',{...ready,definitions:{...definitions,[signature]:"d.version in ('0.2.36')"}}).length,1);
 assert.match(checkCompatibility('0.2.37',{...ready,definitions:{...definitions,[signature]:null}})[0].reason,/inventário/);
});
