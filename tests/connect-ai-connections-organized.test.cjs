const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {parseHTML}=require('linkedom');
const source=fs.readFileSync('dist/admin/admin-connect-ai.js','utf8');
const start=source.indexOf(' function mountConnections(dialog,cloud){'),end=source.indexOf(' function mountScheduling(dialog,cloud){',start);
async function setup(states,{error=false}={}){
 const {document}=parseHTML('<html><body><details open data-connect-ai-connections><p></p><ul></ul></details></body></html>');const details=document.querySelector('details');details.open=true;document.open=true; // linkedom does not reflect the native HTMLDetailsElement.open property from markup.
 const rows=states.map((state,i)=>({id:'a5100000-2026-4000-8000-'+String(i+1).padStart(12,'0'),client_id:'https://chatgpt.com/oauth/client.json',label:'Fixture',created_at:'2026-12-02T10:00:00Z',expires_at:'2099-01-01T00:00:00Z',scopes:['campaigns:publish']}));
 // Stub only the native device panel import, not the eligibility or rendering logic.
 const calls=[];const cloud={connectAIAvailable:true,assistedScheduleAvailable:true,connectAIConnections:async phase=>{calls.push(phase);return rows;},verifyConnectAISchedulingAdmin:async()=>true,connectAISchedulingOptions:async ids=>error?{state:'unavailable'}:{state:'ok',options:ids.map(id=>({id,state:states[rows.findIndex(r=>r.id===id)]}))},schedulingDevicesBrowser:async()=>({})};
 const code=source.slice(start,end).replace("await import('./assisted-schedule-admin.mjs?v=account-security-1-device-bio-2-stage03')","{mountSchedulingDevices:async(body,args)=>{calls.push(args.connectionId);body.textContent='Vincular este aparelho';}}");
 vm.runInNewContext(code+';mountConnections(document,cloud);',{document,cloud,calls,Date,Set,Promise,environmentNames:{unknown:'Ambiente não identificado'},localEnvironment:'unknown',window:{confirm:()=>false}});
 details.dispatchEvent(new document.defaultView.Event('toggle'));for(let i=0;i<30;i++)await Promise.resolve();
 return {details,calls,rows};
}
test('one verified eligible connection first; all other connections collapsed without device panels',async()=>{const f=await setup(['dedicated_unavailable','browser_unlinked','dedicated_unavailable']);assert.match(f.details.textContent,/Conexão principal de agendamento/);assert.match(f.details.textContent,/Outras conexões \(2\)/);assert.equal(f.calls.filter(x=>x===f.rows[1].id).length,1);assert.equal(f.calls.includes(f.rows[0].id),false);assert.equal(f.calls.includes('revoke'),false);});
test('ambiguous or unavailable eligibility never selects a connection',async()=>{for(const f of [await setup(['eligible','browser_unlinked']),await setup(['eligible'],{error:true})]){assert.doesNotMatch(f.details.textContent,/Conexão principal de agendamento/);assert.deepEqual(f.calls,['list']);}});
