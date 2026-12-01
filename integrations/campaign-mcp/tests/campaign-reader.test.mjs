import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createCampaignReader} from '../src/campaign-reader.mjs';

test('leitura consulta apenas RPC nativo fixo e remove destinatários e recibos brutos',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const ownerId='22222222-2222-4222-8222-222222222222';
 const principal={id,ownerId,environment:'test',campaignAdmin:true,scopes:['campaigns:read']};
 let account=ownerId;const calls=[];
 const read=createCampaignReader({publishableKey:'fixture',sessionFor:async()=> 'session',request:async(url,options)=>{
  calls.push([url,options]);
  if(url.endsWith('/user'))return Response.json({id:account});
  return Response.json({campaign_id:id,title:'Campanha',default_destination:'privado',
   publications:[{id,title:'Publicação',revision:2,batches:[{destination:'privado'}]}]});
 }});
 const args={channel:'whatsapp',campaign_id:id};
 assert.deepEqual(await read(principal,'get_campaign',args),{
  campaign:{id,title:'Campanha',state:'active',channel:'whatsapp',next_at:null,archived_at:null,paused_at:null},publications:[{id,title:'Publicação',revision:2,schedules:[{due_at:null,cancelled_at:null,states:[],configured_at:null,sent_at:null,origin:null,delivery_status:'unknown',message_count:null,receipt_count:null,group_count:null,group_names:[],whatsapp_result:{delivery_count:null,server_ack_count:null,send_error_count:null,blocked_count:null,video_conversion_count:null,deadline_reached:null,group_results:null,group_results_truncated:null}}]}],next_offset:null,history:[],recurrences:null
 });
 assert.equal(JSON.parse(calls[1][1].body).p_action,'get');
 await assert.rejects(read({...principal,environment:'production'},'get_campaign',args),/FORBIDDEN/);
 await assert.rejects(read(principal,'publish',args),/CAPABILITY_UNAVAILABLE/);
 assert.equal(calls.length,2);
 account=id;
 await assert.rejects(read(principal,'get_campaign',args),/FORBIDDEN/);
 assert.equal(calls.length,3);
});

test('canal App usa offset, filtra estado e projeta recorrências só quando autorizado',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read']};
 const requests=[];
 const request=async(url,options)=>{
  if(url.endsWith('/user'))return Response.json({id});
  const query=JSON.parse(options.body);
  requests.push(query);
  if(query.p_action==='app_list')return Response.json([
   {campaign_id:id,title:'A',archived_at:'2026-01-01'},
   {campaign_id:id,title:'B',drafts:1,publications:1},
   {campaign_id:id,title:'C',next_at:'2027-01-01'}
  ]);
  if(query.p_action==='app_repeat_list')return Response.json([{id,state:'drafts',dates:['2027-01-01'],rule:{private:true}}]);
  return Response.json({campaign_id:id,title:'A',publications:[]});
 };
 const read=createCampaignReader({publishableKey:'fixture',sessionFor:async()=> 'session',request,channels:['app'],appRecurrences:true});
 const {items,next_offset}=await read(principal,'list_campaigns',{channel:'app',state:'draft',offset:5,limit:1});
 assert.equal(items[0].title,'B');
 assert.equal(next_offset,7);
 assert.deepEqual(requests[0],{p_action:'app_list',p_data:{offset:5}});
 const detail=await read(principal,'get_campaign',{channel:'app',campaign_id:id,include_recurrences:true});
 assert.deepEqual(detail.recurrences,[{id,state:'drafts',configured_at:null,timezone:null,dates:['2027-01-01']}]);
 assert.deepEqual(requests.slice(1).map(entry=>entry.p_action),['app_get','app_repeat_list']);
});

test('WhatsApp: agenda, pausas, recibos e recorrências sem expor identificadores brutos',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read']};
 const requests=[];
 const due=new Date(Date.now()+86400000).toISOString();
 const sent='2026-11-26T21:17:00.000Z';
 const read=createCampaignReader({publishableKey:'fixture',sessionFor:async()=> 'session',request:async(url,options)=>{
  if(url.endsWith('/user'))return Response.json({id});
  const q=JSON.parse(options.body);requests.push([url,q.p_action]);
  if(url.endsWith('neo_campaign_weekly_v1'))return Response.json([{id,state:'active',dates:['2027-01-01T10:30','invalid'],configured_at:sent,rule:{private:'secret'}}]);
  if(q.p_action==='list')return Response.json([{campaign_id:id,title:'Ativa',publications:2,drafts:0},{campaign_id:id,title:'Pausada',paused_at:sent,publications:2}]);
  return Response.json({campaign_id:id,title:'Campanha',publications:[{id,title:'Material',revision:1,batches:[
   {states:['accepted'],message_count:2,receipt_count:2,group_count:1,group_names:['Grupo A'],configured_at:sent,sent_at:sent,origin:'publish',receipt_id:'secret',group_jid:'secret'},
   {states:['waiting'],due_at:due,configured_at:sent,origin:'recurring',message_count:1,receipt_count:0}
  ]}]});
 }});
 const list=await read(principal,'list_campaigns',{channel:'whatsapp'});
 assert.deepEqual(list.items.map(x=>x.state),['active','paused']);
 const detail=await read(principal,'get_campaign',{channel:'whatsapp',campaign_id:id,include_recurrences:true});
 assert.equal(detail.campaign.state,'scheduled');assert.equal(detail.campaign.next_at,due);
 assert.equal(detail.publications[0].schedules[0].delivery_status,'accepted_with_receipt');
 assert.equal(detail.publications[0].schedules[1].delivery_status,'scheduled');
 assert.deepEqual(detail.publications[0].schedules[0].group_names,['Grupo A']);
 assert.equal(detail.recurrences[0].timezone,'America/Sao_Paulo');
 assert.deepEqual(detail.recurrences[0].dates,['2027-01-01T10:30']);
 assert(!JSON.stringify(detail).includes('secret'));
 assert(requests.at(-1)[0].endsWith('neo_campaign_weekly_v1'));
 assert.equal(requests.at(-1)[1],'list');
 await assert.rejects(read({...principal,campaignAdmin:false},'get_campaign',{channel:'whatsapp',campaign_id:id}),/FORBIDDEN/);
});

test('leitura editorial exclui referências brutas e protege publicação excluída',async()=>{
 const id='11111111-1111-4111-8111-111111111111',pid='22222222-2222-4222-8222-222222222222';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read']};let deleted=false,deletedDuringLoad=false,loadCalls=0;
 const read=createCampaignReader({publishableKey:'fixture',sessionFor:async()=> 'session',request:async(url,opts)=>{
  if(url.endsWith('/user'))return Response.json({id});const q=JSON.parse(opts.body);
  if(q.p_action==='get')return Response.json({campaign_id:id,deleted_at:null,publications:[{id:pid,editor_id:pid,revision:2,batches:[],deleted_at:deleted?'2026-01-01':null}]});
  if(q.p_action==='connect_ai_load'){loadCalls++;if(deletedDuringLoad)return Response.json({code:'55000'},{status:400});return Response.json({editor_id:pid,channel:'whatsapp',revision:2,draft:{title:'Material',blocks:[{id:pid,type:'image',text:'Legenda',media_path:'secret/path',ref:'secret',url:'https://secret.invalid'}]}});}
  throw Error('unexpected RPC');
 }});
 const input={channel:'whatsapp',campaign_id:id,publication_id:pid};
 const result=await read(principal,'get_publication_content',input);
 assert.equal(result.editable_draft,true);assert.equal(result.blocks[0].has_attachment,true);assert(!JSON.stringify(result).includes('secret'));
 deleted=true;await assert.rejects(read(principal,'get_publication_content',input),/NOT_FOUND_OR_FORBIDDEN/);assert.equal(loadCalls,1);
 deleted=false;deletedDuringLoad=true;await assert.rejects(read(principal,'get_publication_content',input),/UPSTREAM_UNAVAILABLE/);assert.equal(loadCalls,2);
});
test('catálogos limitam a projeção e não revelam JID ou campos extras',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read']};
 const read=createCampaignReader({publishableKey:'fixture',sessionFor:async()=> 'session',request:async(url,opts)=>{
  if(url.endsWith('/user'))return Response.json({id});
  assert.equal(JSON.parse(opts.body).p_action,'catalog');
  if(url.endsWith('neo_campaign_editor_v1'))return Response.json([{id,label:'Material',price_cents:12345,secret:'x'}]);
  if(url.endsWith('neo_campaign_wa_sync'))return Response.json([{id:'private-jid',name:'Grupo',state:'eligible',members:['secret']},{name:'Indisponível',state:'unavailable'}]);
  throw Error('unexpected RPC');
 }});
 assert.deepEqual(await read(principal,'list_authorized_assets',{channel:'whatsapp',kind:'document'}),{items:[{id,label:'Material',kind:'document'}],limit:30});
 const destinations=await read(principal,'list_destinations',{channel:'whatsapp'});
 assert.equal(destinations.selection_limit,30);
 assert.equal(destinations.items[0].name,'Grupo');
 assert.equal(destinations.items[0].state,'eligible');
 assert.match(destinations.items[0].selector,/^[a-f0-9]{64}$/);
});
test('App diferencia exibição e disponibilidade de envio WhatsApp',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read']};
 const read=createCampaignReader({publishableKey:'fixture',sessionFor:async()=> 'session',channels:['app'],request:async(url)=>{
  if(url.endsWith('/user'))return Response.json({id});
  return Response.json({campaign_id:id,title:'App',publications:[{id,title:'App',revision:1,batches:[{due_at:'2026-01-01T00:00:00Z',states:['accepted']},{due_at:'2026-01-01T00:00:00Z',states:['waiting']},{states:['cancelled']}]}]});
 }});
 const value=await read(principal,'get_campaign',{channel:'app',campaign_id:id});
 assert.deepEqual(value.publications[0].schedules.map(x=>x.delivery_status),['displayed','available_in_app','ended_or_cancelled']);
 assert.equal(value.publications[0].schedules[0].receipt_count,null);
});

 test('WhatsApp detail reflects production preparation and delivery evidence',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read']};
 const read=createCampaignReader({publishableKey:'fixture',sessionFor:async()=> 'session',request:async url=>url.endsWith('/user')?Response.json({id}):Response.json({campaign_id:id,title:'Campanha',publications:[{id,title:'A',revision:2,batches:[{states:['waiting'],deadline_reached:true},{states:['accepted'],message_count:1,delivery_count:1,group_results:[{name:'Grupo A',states:['accepted'],message_count:1,delivery_count:1,destination:'SECRET'}]}]}]})});
 const result=await read(principal,'get_campaign',{channel:'whatsapp',campaign_id:id});
 assert.equal(result.campaign.state,'needs_attention');assert.deepEqual(result.publications[0].schedules.map(s=>s.delivery_status),['deadline_reached','delivered']);assert.equal(result.publications[0].schedules[1].whatsapp_result.group_results[0].status,'delivered');assert(!JSON.stringify(result).includes('SECRET'));
 });

test('App report validates campaign and publication before aggregate projection',async()=>{
 const id='11111111-1111-4111-8111-111111111111',pid='22222222-2222-4222-8222-222222222222';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read']};let reports=0;
 const read=createCampaignReader({publishableKey:'fixture',sessionFor:async()=> 'session',channels:['app'],request:async(url,opts)=>{
 if(url.endsWith('/user'))return Response.json({id});const q=JSON.parse(opts.body);
 if(url.endsWith('neo_campaign_central_v1')){assert.equal(q.p_action,'app_get');return Response.json({campaign_id:id,publications:[{id:pid,deleted_at:null}]});}
 assert(url.endsWith('neo_campaign_app_summary_mcp_v1'));assert.equal(q.p_action,undefined);assert.deepEqual(q.p_data,{campaign_id:id,publication_id:pid});reports++;return Response.json({"eligible":12,"not_viewed":5,"views":11,"viewers":8,"eligible_viewers":7,"clickers":3,"push_accepted":6,"push_failed":1,"push_unavailable":2,"push_unauthorized":4,"push_pending":3,"rows":[{"name":"PRIVATE","email":"PRIVATE","user_id":"PRIVATE"}],"timeline":[{"user_id":"PRIVATE"}]});
 }});
 const input={channel:'app',campaign_id:id,publication_id:pid};const result=await read(principal,'get_app_campaign_report',input);assert.equal(result.views,11);assert.equal(result.push,null);assert(!JSON.stringify(result).includes('PRIVATE'));
 await assert.rejects(read(principal,'get_app_campaign_report',{...input,publication_id:id}),/NOT_FOUND_OR_FORBIDDEN/);
 await assert.rejects(read(principal,'get_app_campaign_report',{...input,history_user_id:id}),/INVALID_INPUT/);
 await assert.rejects(read({...principal,environment:'production'},'get_app_campaign_report',input),/FORBIDDEN/);assert.equal(reports,1);
});

test('schedule proposal verifies live group eligibility and only calls read actions',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read']};
 let state='eligible';const actions=[];
 const read=createCampaignReader({publishableKey:'fixture',sessionFor:async()=> 'session',request:async(url,options)=>{
  if(url.endsWith('/user'))return Response.json({id});
  const {p_action}=JSON.parse(options.body);actions.push(p_action);
  if(p_action==='get')return Response.json({campaign_id:id,deleted_at:null,publications:[{id,revision:1,batches:[]}]});
  if(p_action==='connect_ai_load')return Response.json({channel:'whatsapp',editor_id:id,revision:1,draft:{
   groups:['private-group'],blocks:[{type:'text',text:'fixture'}]
  }});
  assert.equal(p_action,'catalog');
  return Response.json([{id:'private-group',state}]);
 }});
 const scheduled=new Date(Date.now()+24*3600*1000).toISOString().replace(/\.\d{3}Z$/,'Z');
 const args={channel:'whatsapp',campaign_id:id,publication_id:id,scheduled_at:[scheduled]};
 const result=await read(principal,'review_publication_schedule',args);
 assert.equal(result.status,'proposal_only');assert.equal(result.destination_count,1);
 assert.equal(JSON.stringify(result).includes('private-group'),false);
 assert.deepEqual(actions,['get','connect_ai_load','catalog']);
 state='stale';
 await assert.rejects(read(principal,'review_publication_schedule',args),/CAPABILITY_UNAVAILABLE/);
});

test('operation handoff exposes a code and a restricted result, with no confirm transport',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
 const phases=[];
 const read=createCampaignReader({publishableKey:'fixture',operationHandoff:true,sessionFor:async()=> 'session',
  request:async(url,options)=>{
   if(url.endsWith('/user'))return Response.json({id});
   assert.ok(url.endsWith('/neo_campaign_operation_browser_v1'));
   const {p_phase,p_data}=JSON.parse(options.body);phases.push(p_phase);
   if(p_phase==='preview'){
    assert.deepEqual(p_data,{campaign_id:id,publication_id:id,action:'schedule'});
    return Response.json({id,destinations:['privado'],messages:['privado']});
   }
   assert.equal(p_phase,'status');assert.deepEqual(p_data,{id});
   return Response.json({state:'registered',batch_id:id,unexpected:'privado'});
  }});
 const proposal=await read(principal,'prepare_operation_handoff',{channel:'whatsapp',campaign_id:id,publication_id:id,action:'schedule'});
 assert.equal(proposal.preview_id,id);
 assert.equal(JSON.stringify(proposal).includes('privado'),false);
 assert.deepEqual(await read(principal,'get_operation_result',{channel:'whatsapp',preview_id:id}),{state:'registered',batch_id:id});
 await assert.rejects(read(principal,'confirm_operation',{channel:'whatsapp',preview_id:id}),/CAPABILITY_UNAVAILABLE/);
 await assert.rejects(read({...principal,scopes:['campaigns:read']},'get_operation_result',{channel:'whatsapp',preview_id:id}),/CAPABILITY_UNAVAILABLE/);
 assert.deepEqual(phases,['preview','status']);
});

test('handoff accepts distinct publication IDs or a weekly rule, and projects per-publication results',async()=>{
 const id='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
 const calls=[];
 const read=createCampaignReader({publishableKey:'fixture',operationHandoff:true,sessionFor:async()=> 'session',
  request:async(url,options)=>{
   if(url.endsWith('/user'))return Response.json({id});
   const body=JSON.parse(options.body);
   calls.push(body);
   if(body.p_phase==='preview')return Response.json({id});
   return Response.json({state:'registered',publications:[id,other].map(publication_id=>
    ({publication_id,batch_id:id,state:'registered',private:'discard'}))});
  }});
 const args={channel:'whatsapp',campaign_id:id};
 await read(principal,'prepare_operation_handoff',{...args,action:'schedule_batch',publication_ids:[id,other]});
 await assert.rejects(read(principal,'prepare_operation_handoff',{...args,action:'schedule_batch',publication_ids:[id,id]}),/INVALID_INPUT/);
 const weekly_rule={start:'2026-12-02',end:'2026-12-09',time:'19:00',days:[3],count:2};
 await read(principal,'prepare_operation_handoff',{...args,action:'recurrence',publication_id:id,weekly_rule});
 const result=await read(principal,'get_operation_result',{channel:'whatsapp',preview_id:id});
 assert.deepEqual(calls.map(call=>call.p_phase),['preview','preview','status']);
 assert.deepEqual(calls[0].p_data.publication_ids,[id,other]);
 assert.deepEqual(calls[1].p_data.weekly_rule,weekly_rule);
 assert.equal(result.publications.length,2);
 assert.equal(JSON.stringify(result).includes('private'),false);
});

test('draft copies only use native copy contracts and do not call schedule or publish',async()=>{
 const id='11111111-1111-4111-8111-111111111111',request='22222222-2222-4222-8222-222222222222';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
 const calls=[];
 const read=createCampaignReader({publishableKey:'fixture',operationHandoff:true,sessionFor:async()=> 'session',
  request:async(url,options)=>{
   if(url.endsWith('/user'))return Response.json({id});
   assert.ok(url.endsWith('/neo_campaign_central_v1'));
   const body=JSON.parse(options.body);calls.push(body);
   return Response.json(body.p_action==='duplicate'?{editor_id:request,revision:1}:{campaign_id:request,channel:'app'});
  }});
 const args={channel:'whatsapp',campaign_id:id,request_id:request,confirmed:true};
 await assert.rejects(read(principal,'copy_campaign_channel_draft',{...args,confirmed:false}),/INVALID_INPUT/);
 await assert.rejects(read({...principal,scopes:['campaigns:read']},'copy_campaign_channel_draft',args),/CAPABILITY_UNAVAILABLE/);
 assert.deepEqual(await read(principal,'duplicate_publication_draft',{...args,publication_id:id}),
  {state:'draft',channel:'whatsapp',campaign_id:id,publication_id:request});
 assert.deepEqual(await read(principal,'copy_campaign_channel_draft',args),{state:'draft',campaign_id:request,channel:'app'});
 assert.deepEqual(calls.map(call=>call.p_action),['duplicate','copy_channel']);
 assert.equal(calls[0].p_data.planned_local,'');
 assert.equal(calls[1].p_data.request_id,request);
});

test('management proposals preserve typed input and never call privileged confirmation',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
 const calls=[];
 const read=createCampaignReader({publishableKey:'fixture',operationHandoff:true,sessionFor:async()=> 'session',
  request:async(url,options)=>{
   if(url.endsWith('/user'))return Response.json({id});
   calls.push(JSON.parse(options.body));
   return Response.json({id,state:'paused',destination:'private'});
  }});
 const base={channel:'whatsapp',campaign_id:id,publication_id:id};
 for(const params of [
  {action:'replace_schedule',batch_id:id,new_local:'2026-12-03T08:30'},
  {action:'pause',expected_enabled:true},{action:'resume',expected_enabled:false},
  {action:'retry',batch_id:id,destination_selector:'a'.repeat(64)}
 ]){
  const result=await read(principal,'prepare_operation_handoff',{...base,...params});
  assert.equal(result.preview_id,id);
  assert.equal(calls.at(-1).p_phase,'preview');
  assert.deepEqual(calls.at(-1).p_data,{campaign_id:id,publication_id:id,...params});
 }
 await assert.rejects(read(principal,'prepare_operation_handoff',{...base,action:'retry',batch_id:id,destination_selector:'123@g.us'}),/INVALID_INPUT/);
 assert.deepEqual(await read(principal,'get_operation_result',{channel:'whatsapp',preview_id:id}),{state:'paused'});
 assert.equal(calls.at(-1).p_phase,'status');
});

test('commercial preview uses the saved revision and redacts storage data',async()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const principal={id,ownerId:id,environment:'test',campaignAdmin:true,scopes:['campaigns:read','campaigns:drafts']};
 const actions=[];
 const reader=createCampaignReader({publishableKey:'fixture',operationHandoff:true,sessionFor:async()=> 'session',request:async(url,options)=>{
  if(url.endsWith('/user'))return Response.json({id});
  const call=JSON.parse(options.body);
  actions.push(call);
  if(call.p_action==='get')return Response.json({campaign_id:id,deleted_at:null,publications:[{id,revision:7}]});
  return Response.json({preview_valid:true,confirmation_fingerprint:'discard',preview:{messages:[
   {kind:'album',album_items:[{media_path:'private/gallery',text:'Oferta R$ 100'}]},
   {kind:'link',body:'https://teste.app.neopep.com.br/?product=fixture\nhttps://private.example/storage/v1/object/sign/key?token=secret'}
  ]}});
 }});
 const out=await reader(principal,'review_commercial_publication',{channel:'whatsapp',campaign_id:id,publication_id:id,scheduled:true});
 assert.deepEqual(actions.map(x=>x.p_action),['get','product_preview']);
 assert.deepEqual(actions[1].p_data,{campaign_id:id,publication_id:id,revision:7,scheduled:true});
 assert.deepEqual(out,{state:'preview',revision:7,messages:[
  {kind:'album',body:'',captions:['Oferta R$ 100']},
  {kind:'link',body:'https://teste.app.neopep.com.br/?product=fixture',captions:[]}
 ]});
});
