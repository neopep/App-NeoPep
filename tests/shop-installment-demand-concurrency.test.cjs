const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync('dist/shop.js','utf8');
const section=source.slice(source.indexOf(' function queueInstallmentDemand('),source.indexOf(' async function readInstallments('));
test('último total permanece na fila enquanto a consulta anterior está ativa',async()=>{
 const calls=[],pending=[],timers=new Map();let id=0;
 const window={NeoCloud:{shopInstallmentDemand:p=>{calls.push(p.amount_cents);return new Promise(resolve=>pending.push(resolve));}}};
 const api=new Function('window','setTimeout','clearTimeout','installmentRows','paintInstallmentSlots','readInstallments',
 'let owner="fixture",generation=1,installmentState={enabled:true,environment:"production",quotes:[]},demandTimer=null,demandActive=false,demandView=null;const demandAttempts=new Map();'+section+';return {queueInstallmentDemand}')(
 window,fn=>{timers.set(++id,fn);return id},key=>timers.delete(key),()=>({rows:[]}),()=>{},async()=>{});
 const run=()=>{const fn=[...timers.values()][0];timers.clear();return fn();};
 api.queueInstallmentDemand({amount:10000,state:'SC'});const first=run();
 api.queueInstallmentDemand({amount:20000,state:'SC'});api.queueInstallmentDemand({amount:30000,state:'SC'});
 assert.deepEqual(calls,[10000]);assert.equal(timers.size,0);
 pending.shift()();await first;const second=run();assert.deepEqual(calls,[10000,30000]);pending.shift()();await second;assert.equal(timers.size,0);
});
test('dados financeiros não persistem na troca de conta',()=>{assert.match(source,/demandAttempts\.clear\(\);installmentPreferences\.clear\(\);cartInstallmentPreference=null;[^\n]*?feeSnapshot=null;feeSyncMessage='';generalInstallments=null;/);assert.match(source,/if\(!data\?\.can_manage\|\|!snapshot\)return '';/);});
