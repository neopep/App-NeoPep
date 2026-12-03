const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {execFileSync}=require('node:child_process');
const vm=require('node:vm');

const path='dist/admin/campaign-editor.js';
const candidate=readFileSync(path,'utf8');
const baseline='4d514145d7a7f6c27a0f9c5d020d5e40cb22b74e';
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(source){
 let now=0,tick,deny=false,commands=[],blocked=null;
 const calls=[],metrics=[],listeners=new Map();
 const element=()=>({isConnected:true,append(){},replaceChildren(){},addEventListener(){},removeEventListener(){}});
 const document={hidden:false,createElement:element,createDocumentFragment:element,
  addEventListener(type,fn){listeners.set(type,fn);},removeEventListener(type){listeners.delete(type);}};
 const cloud={user:{id:'fixture'},async connectAdmin(action){
  calls.push([now,action]);
  if(action==='health'&&deny)throw Error('temporary failure');
  if(action==='wa_reconnect_status'){if(blocked)await blocked;return commands;}
  return {server_now:new Date(now).toISOString(),devices:[],connections:[]};
 }};
 const scope={document,performance,Date:class extends Date{static now(){return now;}},
  setInterval(fn){tick=fn;return 1;},clearInterval(){tick=null;}};
 const code=source.slice(source.indexOf(' function campaignConnectView('),source.indexOf(' function richHistoryGroups('));
 const mount=vm.runInNewContext(code+';mountCampaignConnectStatus',scope);
 const monitor=mount({root:element(),cloud,onPoll:data=>metrics.push(data)});
 return {calls,metrics,monitor,cloud,document,visibility(){listeners.get('visibilitychange')?.();},
  deny(value){deny=value;},commands(value){commands=value;},block(value){blocked=value;},
  async advance(time){now=time;tick?.();await flush();}};
}

test('diagnóstico ocioso espaça leituras; reconexão pendente mantém cadência e foco atualiza',async()=>{
 const f=fixture(candidate);
 await flush();
 for(let ms=15000;ms<=300000;ms+=15000)await f.advance(ms);
 assert.equal(f.calls.length,22);
 assert.equal(f.metrics.length,11);
 assert.equal(f.metrics.reduce((n,row)=>n+row.calls,0),22);
 assert.ok(f.metrics.every(row=>row.transport==='supabase_rpc'&&row.durationMs>=0&&!row.failed));
 f.document.hidden=true;
 await f.advance(315000);
 assert.equal(f.calls.length,22);
 f.commands([{state:'claimed'}]);f.document.hidden=false;f.visibility();
 await flush();
 await f.advance(330000);
 assert.equal(f.calls.length,26);
 f.cloud.user={id:'other'};
 await f.advance(345000);
 assert.equal(f.calls.length,26);
 f.visibility();
 assert.equal(f.calls.length,26);
});

test('falha parcial não sobrepõe leituras e o backoff volta ao normal após recuperação',async()=>{
 const f=fixture(candidate);
 await flush();f.deny(true);
 let unblock;
 f.block(new Promise(resolve=>{unblock=resolve;}));
 await f.advance(30000);
 await f.monitor.refresh();
 await f.advance(45000);
 assert.equal(f.calls.length,4);
 f.block(null);unblock();await flush();
 await f.advance(60000);
 assert.equal(f.calls.length,4);
 await f.advance(75000);
 assert.equal(f.calls.length,6);
 f.deny(false);
 for(let ms=90000;ms<=135000;ms+=15000)await f.advance(ms);
 assert.equal(f.calls.length,8);
 assert.equal(f.metrics.at(-1).failed,false);
 await f.advance(165000);
 assert.equal(f.calls.length,10);
});

test('comparação local reproduzível com a implementação anterior', {skip:process.env.NEO_POLL_COMPARISON!=='1'},async()=>{
 const previous=execFileSync('git',['show',baseline+':'+path],{encoding:'utf8'});
 for(const scenario of ['idle','outage']){
  const results=[];
  for(const source of [previous,candidate]){
   const f=fixture(source);
   await flush();
   for(let ms=15000;ms<=300000;ms+=15000){
    f.deny(scenario==='outage'&&ms<=120000);
    await f.advance(ms);
   }
   results.push(f.calls.length);
  }
  assert.deepEqual(results,scenario==='idle'?[42,22]:[42,18]);
  console.log(JSON.stringify({scenario,before:results[0],after:results[1],unit:'supabase_rpc'}));
 }
});
