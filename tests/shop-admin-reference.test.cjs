const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('admin reference simulates the discounted price and marks financing beyond the selected limit',()=>{
 const shop=fs.readFileSync('dist/shop.js','utf8');
 const table=new Function('C','e',shop.slice(shop.indexOf(' function estimateInstallmentMargin('),shop.indexOf(' async function mountProductInstallment('))+'return sellerReferenceTable')({money:String},String);
 const html=table(10000,5000);
 assert.match(html,/<td>10x<\/td><td>16,82%<\/td><td>299<\/td><td>1682<\/td><td>8019<\/td><td>3019/);
 assert.match(html,/18x · fora do limite atual/);
 assert.equal((html.match(/<tbody>/g)||[]).length,1);
 assert.match(table(10000,null),/Custo não informado/);
});
