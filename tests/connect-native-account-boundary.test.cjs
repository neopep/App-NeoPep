const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');

test('respostas administrativas e do Connect não atravessam a troca de conta',async()=>{
 const code=readFileSync('src/cloud.js','utf8');
 const source=code.slice(code.indexOf('async function accountScopedRPC('),code.indexOf('\n}',code.indexOf('async function accountScopedRPC('))+2);
 let finish;
 const args={p_action:'wa_reconnect_status',p_data:{}};
 const context={identityVersion:1,ok:r=>r.data,need:()=>({rpc:(name,body)=>{
  assert.equal(name,'neo_connect_admin');
  assert.equal(body,args);
  return new Promise(resolve=>{finish=resolve;});
 }})};
 const rpc=vm.runInNewContext(source+'\naccountScopedRPC',context);
 const stale=rpc('neo_connect_admin',args);
 context.identityVersion++;
 finish({data:{state:'completed'}});
 await assert.rejects(stale,/A conta mudou/);
 const ordinary=rpc('neo_connect_admin',args);
 finish({data:{state:'pending'}});
 assert.deepEqual(await ordinary,{state:'pending'});
 for(const method of ['connectWaConnections','connectWaGroups','connectAdmin','adminOperations','adminSystem',
  'adminSummary','adminEngagement','adminAudience','adminSignupExport','adminSignups']){
  const line=code.split('\n').find(line=>line.startsWith(' async '+method+'('));
  assert.match(line,/return accountScopedRPC\(/);
 }
});
