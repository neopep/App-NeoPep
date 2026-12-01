import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDraftJobService} from '../src/draft-job-service.mjs';
import {createHandler} from '../src/worker.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const p={id:id(1),ownerId:id(2),environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts'],expiresAt:Date.now()+60000};
test('job catalog requires explicit Teste scope and guide; stages parts and uses runner',async()=>{
 const calls=[];let allowed=true;
 const broker={assemble:async(p,j,a,d)=>{calls.push({a,d});return {jobId:j,state:'assembling',received:0,expected:60};},claim:async()=>[],control:async()=>({id:id(3),state:'active',items:[]})};
 const service=createDraftJobService({broker,writeDraft:async()=>{},authorizeCurrent:async()=>allowed});
 const handler=createHandler({authorize:async()=>p,writeDraft:async()=>{},runJob:service,guideReceipts:{issue:async()=>'proof',verify:async(p,v)=>v==='proof'}});
 const invoke=async(name,args)=> (await handler(new Request('https://example.invalid/mcp',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer fixture'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}))).json();
 const guide=(await invoke('get_publication_guide',{})).result.structuredContent;
 assert.ok(guide.operations.find(x=>x.name==='lotes').available);
 const args={jobId:id(3),channel:'app',campaignId:id(4),expected:60,guideVersion:guide.guide_version,guideReceipt:'proof'};
 assert.ok((await invoke('create_draft_job',{...args,guideReceipt:'wrong'})).result.isError);
 await invoke('create_draft_job',args);
 const {expected,...part}=args;
 await invoke('append_draft_job_items',{...part,offset:0,items:[{publicationId:id(5),requestId:id(6),title:'Fixture',blocks:[{id:id(7),text:'Texto'}]}]});
 assert.deepEqual(calls.map(x=>x.a),['begin','append']);
 assert.deepEqual((await invoke('run_draft_job_chunk',{jobId:id(3),guideVersion:guide.guide_version,guideReceipt:'proof'})).result.structuredContent.results,[]);
 allowed=false;assert.ok((await invoke('seal_draft_job',{jobId:id(3),guideVersion:guide.guide_version,guideReceipt:'proof'})).result.isError);
 const noJobs=createHandler({authorize:async()=>p,writeDraft:async()=>{},guideReceipts:{issue:async()=>'proof',verify:async()=>true}});
 const list=await (await noJobs(new Request('https://example.invalid/mcp',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer fixture'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})}))).json();
 assert.ok(!list.result.tools.some(t=>t.name==='create_draft_job'));
});

test('job assembly advertises and accepts ticket blocks only with WhatsApp media enabled',async()=>{
 const calls=[];
 const broker={assemble:async(...args)=>{calls.push(args);return {};},claim:async()=>[]};
 const input={jobId:id(3),channel:'whatsapp',campaignId:id(4),offset:24,
  items:[{publicationId:id(5),requestId:id(6),title:'Dia 25',plannedLocal:'2027-01-25T08:00',
   blocks:[{id:id(7),text:'Legenda',mediaTicketId:id(8)}]}]};
 const opts={broker,writeDraft:async()=>{},authorizeCurrent:async()=>true};
 const service=createDraftJobService({...opts,mediaHttp:true});
 const handler=createHandler({authorize:async()=>p,writeDraft:async()=>assert.fail('must use job service'),
  runJob:service,mediaHttpEnabled:true,guideReceipts:{issue:async()=>'proof',verify:async()=>true}});
 const invoke=async(method,params)=>(await handler(new Request('https://example.invalid/mcp',{method:'POST',
  headers:{'Content-Type':'application/json',Authorization:'Bearer fixture'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}))).json();
 const listing=await invoke('tools/list');
 const schema=listing.result.tools.find(t=>t.name==='append_draft_job_items').inputSchema;
 assert.match(JSON.stringify(schema),/mediaTicketId/);
 const guide=(await invoke('tools/call',{name:'get_publication_guide',arguments:{}})).result.structuredContent;
 const reply=await invoke('tools/call',{name:'append_draft_job_items',
  arguments:{...input,guideVersion:guide.guide_version,guideReceipt:'proof'}});
 assert.deepEqual(reply.result.structuredContent,{});
 assert.deepEqual(calls[0][3],{channel:input.channel,campaignId:input.campaignId,offset:24,items:input.items});
 await assert.rejects(service(p,'append_draft_job_items',{...input,channel:'app'}),/INVALID_DRAFT/);
 await assert.rejects(createDraftJobService(opts)(p,'append_draft_job_items',input),/INVALID_JOB/);
 assert.equal(calls.length,1);
});
