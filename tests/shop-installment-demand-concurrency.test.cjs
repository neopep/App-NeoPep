const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync('dist/shop.js','utf8');
const section=source.slice(source.indexOf(' async function withInstallmentDeadline('),source.indexOf(' function installmentDisplay('));
function fixture({quotes=async()=>({enabled:true,environment:'production',quotes:[]}),products=[]}={}){
 const calls=[],pending=[],timers=new Map();let id=0;
 const window={NeoCloud:{shopInstallmentQuotes:quotes,shopInstallmentDemand:p=>{
  calls.push(p.amount_cents);return new Promise(resolve=>pending.push(resolve));
 }}};
 const api=new Function('window','setTimeout','clearTimeout','installmentRows','paintInstallmentSlots','displayPrice','products',
 'let owner="fixture",generation=1,installmentState={enabled:true,environment:"production",quotes:[]},installmentReadFailed=false,installmentRequest=0,demandTimer=null,demandActive=null,demandView=null,selected=null,mode="catalog",quote=null;const data={products},demandAttempts=new Map();'+section+';return {queueInstallmentDemand,readInstallments,active:()=>demandActive,failed:()=>installmentReadFailed}')(
 window,(fn,ms)=>{timers.set(++id,{fn,ms});return id},key=>timers.delete(key),()=>({rows:[]}),()=>{},p=>p.price_cents,products);
 const run=ms=>{
  const entry=[...timers].find(([,timer])=>timer.ms===ms);
  assert.ok(entry,'timer '+ms);
  timers.delete(entry[0]);return entry[1].fn();
 };
 return {api,calls,pending,timers,run};
}
test('último total permanece na fila enquanto a consulta anterior está ativa',async()=>{
 const {api,calls,pending,timers,run}=fixture();
 api.queueInstallmentDemand({amount:10000,state:'SC'});const first=run(300);
 api.queueInstallmentDemand({amount:20000,state:'SC'});api.queueInstallmentDemand({amount:30000,state:'SC'});
 assert.deepEqual(calls,[10000]);assert.equal(timers.size,1);
 pending.shift()({status:'busy'});await first;
 const second=run(300);assert.deepEqual(calls,[10000,30000]);
 pending.shift()({status:'cooldown'});await second;assert.equal(timers.size,0);
 assert.equal(api.active(),null);
});
test('timeout encerra espera, libera a fila e não repete o mesmo preço',async()=>{
 const {api,calls,pending,run}=fixture();
 api.queueInstallmentDemand({amount:10000,product:'a'});const first=run(300);
 api.queueInstallmentDemand({amount:20000,product:'b'});
 run(32000);await first;
 assert.equal(api.active(),null);
 assert.equal(api.queueInstallmentDemand({amount:10000,product:'a'}),false);
 const next=run(300);assert.deepEqual(calls,[10000,20000]);
 pending.shift()({status:'success'});pending.shift()({status:'no_options'});
 await next;assert.equal(api.active(),null);
});
test('cache pendente após sucesso tem prazo e a consulta seguinte avança para outro produto',async()=>{
 let reads=0;
 const {api,calls,pending,run}=fixture({
  products:[{id:'a',price_cents:10000,stock:1},{id:'b',price_cents:20000,stock:1}],
  quotes:()=>++reads===1?new Promise(()=>{}):Promise.resolve({enabled:true,environment:'production',quotes:[]})
 });
 api.queueInstallmentDemand({amount:10000,product:'a'});const first=run(300);
 pending.shift()({status:'success'});
 await new Promise(setImmediate);run(6500);await first;
 assert.equal(api.active(),null);assert.equal(api.failed(),true);
 await api.readInstallments();const next=run(300);
 assert.deepEqual(calls,[10000,20000]);
 pending.shift()({status:'no_options'});await next;
});
test('dados financeiros não persistem na troca de conta',()=>{assert.match(source,/demandAttempts\.clear\(\);installmentPreferences\.clear\(\);cartInstallmentPreference=null;[^\n]*?feeSnapshot=null;feeSyncMessage='';generalInstallments=null;/);assert.match(source,/installmentState=null;installmentReadFailed=false;/);assert.match(source,/if\(!data\?\.can_manage\|\|!snapshot\)return '';/);});
