import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const read=n=>readFileSync(new URL('../src/'+n,import.meta.url),'utf8');
const unexport=s=>s.replaceAll("export function ","function ").replaceAll("export const ","const ");
const compile=new Function("AbortSignal","structuredClone",unexport(read("draft-plan.mjs"))+"\nreturn (()=>{"+unexport(read("production-app-drafts.mjs").replace(/^import .*;\n/gm,""))+"\nreturn {createProductionAppDrafts,productionAppTools}})();");
async function acceptance(compile){
 const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
 const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error('mismatch '+JSON.stringify([a,b]))};
 const reject=async(fn,msg)=>{try{await fn()}catch(e){eq(e.message,msg);return}throw Error('expected '+msg)};
 const p={id:id(1),ownerId:id(2),environment:'production',campaignAdmin:true,expiresAt:Date.now()+60000,scopes:['campaigns:read','campaigns:drafts','campaigns:app-drafts']};
 const c=id(3),pub=id(4),rid=id(5),block=id(6),g={guideVersion:'v',guideReceipt:'r'}, prior={title:'Fixture',blocks:[{id:block,type:'text',text:'original'}],groups:[],audience:'all',timezone:'America/Sao_Paulo',planned_local:''};
 let calls=[],gate=true,locked=false,rev=2;
 const {createProductionAppDrafts:make,productionAppTools:tools}=compile({timeout:()=>null},x=>JSON.parse(JSON.stringify(x)));
 const conf={enabled:true,copyEnabled:true,authorizeCurrent:async()=>gate,sessionFor:async()=> 'fixture',publishableKey:'fixture',request:async(url,opts)=>{const a=JSON.parse(opts.body);calls.push({url,a});return {ok:true,json:async()=>url.endsWith('copy_text_v1')?{campaign_id:id(7),channel:a.p_data.channel==='app'?'whatsapp':'app'}:a.p_action==='create'?{campaign_id:c}:a.p_action==='save'?{revision:a.p_data.revision+1}:a.p_action==='get'?{campaign_id:c,deleted_at:null,publications:[{id:pub,revision:rev,batches:locked?[{}]:[]}]}:{editor_id:pub,channel:'app',revision:rev,draft:prior}}}};
 const f=make(conf),receipts={verify:async(_p,r)=>r==='r'},go=(name,args,principal=p)=>f(principal,name,{...args,...g},'v',receipts);
 const cases=[];async function test(name,fn){await fn();cases.push(name);}
 await test('disabled gates and old scopes',async()=>{eq(make({...conf,enabled:false}),undefined);eq(tools(false).length,3);await reject(()=>go('create_app_campaign_draft',{title:'Fixture',requestId:rid},{...p,scopes:p.scopes.slice(0,2)}),'FORBIDDEN');eq(calls.length,0)});
 await test('create native App parent only',async()=>{eq(await go('create_app_campaign_draft',{title:'Fixture',requestId:rid}),{campaignId:c,channel:'app',status:'draft_created_or_reused'});eq(calls.at(-1).a.p_action,'create')});
 await test('new App draft neutral controls',async()=>{await go('add_app_text_publication',{campaignId:c,publicationId:pub,requestId:rid,title:'Fixture',blocks:[{id:block,text:'new'}]});const d=calls.at(-1).a.p_data.draft;eq([d.groups,d.planned_local,d.audience],[[],'','all']);eq('app_settings'in d,false)});
 const edit={campaignId:c,publicationId:pub,requestId:rid,revision:2,edits:[{id:block,text:'edited'}]};
 await test('edit preserves native controls and source snapshot',async()=>{const result=await go('edit_app_text_publication',edit);eq(result.revision,3);const d=calls.at(-1).a.p_data.draft;eq({...d,blocks:prior.blocks},prior);eq(d.blocks[0].text,'edited');eq(prior.blocks[0].text,'original')});
 await test('revision and locked draft rejected',async()=>{rev=3;await reject(()=>go('edit_app_text_publication',edit),'REVISION_CONFLICT');rev=2;locked=true;await reject(()=>go('edit_app_text_publication',edit),'DRAFT_LOCKED');locked=false});
 await test('copy both channels only with confirmation',async()=>{await reject(()=>go('copy_text_campaign_channel',{channel:'app',campaignId:c,requestId:rid,confirmed:false}),'INVALID_DRAFT');for(const channel of ['app','whatsapp']){const x=await go('copy_text_campaign_channel',{channel,campaignId:c,requestId:rid,confirmed:true});eq(x.channel,channel==='app'?'whatsapp':'app');eq(Object.keys(calls.at(-1).a.p_data).sort(),['campaign_id','channel','confirmed','request_id'])}});
 await test('revocation and guide failure before call',async()=>{const n=calls.length;await reject(()=>f(p,'create_app_campaign_draft',{title:'Fixture',requestId:rid,...g,guideReceipt:'bad'},'v',receipts),'GUIDE_REFRESH_REQUIRED');gate=false;await reject(()=>go('create_app_campaign_draft',{title:'Fixture',requestId:rid}),'FORBIDDEN');eq(calls.length,n)});
 return cases;
}
test('App draft runtime: seven isolated scenarios',async()=>{if((await acceptance(compile)).length!==7)throw Error('incomplete');});
