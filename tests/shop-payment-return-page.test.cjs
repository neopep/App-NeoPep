const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync('dist/payment-return.js','utf8');
const order='11111111-2222-4333-8444-555555555555';
function run(url){
 const link={},destinations=[];
 const document={querySelector:selector=>selector==='[data-return-link]'?link:null};
 const location={href:url,replace:destination=>destinations.push(destination)};
 vm.runInNewContext(source,{URL,document,location});
 assert.deepEqual(destinations,[link.href]);
 return new URL(link.href);
}
test('retorno mantém origem e aba, encaminhando apenas a identificação do pedido',()=>{
 const result=run('https://teste.example/neo/payment-return.html?result=success&order='+order+'&status=approved');
 assert.equal(result.href,'https://teste.example/neo/?order='+order);
});
test('retorno sem um ID inequívoco abre Meus pedidos sem aceitar outro destino',()=>{
 const result=run('https://teste.example/payment-return.html?order='+order+'&order='+order+'&next=https://other.example');
 assert.equal(result.href,'https://teste.example/?meus_pedidos=1');
 assert.doesNotMatch(fs.readFileSync('dist/payment-return.html','utf8'),/Pagamento aprovado|target="_blank"/);
});
