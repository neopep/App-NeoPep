import {destinationSelector} from './destination-catalog.mjs';
import {preparePublicationProposal} from './publication-proposal.mjs';
import {campaignStatus,projectWhatsAppResult} from './campaign-status.mjs';
import {projectAppReport} from './app-report.mjs';
import {projectEditorialDraft} from './editorial-projection.mjs';
import {testProfile} from './environments.mjs';
import {reviewLibraryMaterial} from './library-share-review.mjs';
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const label=value=>typeof value==='string'?value.slice(0,200):'';
const states=['archived','paused','needs_attention','scheduled','in_progress','draft','active','unknown'];
const instant=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
const deliveryStates=new Set(['waiting','leased','started','uncertain','refused','accepted','cancelled','failed']);
const pendingStates=new Set(['waiting','leased','started']);
const failureStates=new Set(['uncertain','refused','failed']);
const batches=row=>Array.isArray(row.batches)?row.batches:[];
const batchStates=batch=>[...new Set((Array.isArray(batch.states)?batch.states:[]).filter(value=>deliveryStates.has(value)))];
const future=batch=>!batch.cancelled_at&&Date.parse(batch.due_at)>Date.now()&&batchStates(batch).some(s=>pendingStates.has(s));
const sortedNext=rows=>rows.map(b=>instant(b.due_at)).filter(Boolean).sort()[0]??null;
const sumState=row=>{
 if(row.archived_at)return 'archived';
 if(row.paused_at)return 'paused';
 if(Number(row.problems)>0)return 'needs_attention';
 if(row.next_at&&Date.parse(row.next_at)>Date.now()&&(row.pending===undefined||Number(row.pending)>0))return 'scheduled';
 if(Number(row.pending)>0)return 'in_progress';
 if(row.publications!==undefined&&Number(row.drafts)===Number(row.publications))return 'draft';
 if(Number(row.publications)>0)return 'active';
 return 'unknown';
};
const summary=(row,channel)=>({id:row.campaign_id,title:label(row.title),state:sumState(row),channel,
 next_at:row.archived_at||row.paused_at||!(Date.parse(row.next_at)>Date.now())||(row.pending!==undefined&&Number(row.pending)===0)?null:instant(row.next_at),
 archived_at:instant(row.archived_at),paused_at:instant(row.paused_at)});
const detailSummary=(row,publications,channel)=>({
 ...row,publications:publications.length,drafts:publications.filter(p=>batches(p).length===0).length,
 problems:publications.filter(p=>batches(p).some(b=>channel==='whatsapp'?['uncertain','needs_attention','partial','send_error','video_conversion_failed','paused_previous_421','deadline_reached','computer_offline','authentication_required','connection_delayed'].includes(campaignStatus(b)):batchStates(b).some(s=>failureStates.has(s)))).length,
 pending:publications.filter(p=>batches(p).some(b=>!b.cancelled_at&&batchStates(b).some(s=>pendingStates.has(s)))).length,
 next_at:sortedNext(publications.flatMap(batches).filter(future))
});
const appStatus=batch=>{
 if(batch.cancelled_at)return 'cancelled';
 if(Date.parse(batch.due_at)>Date.now())return 'scheduled';
 if(batchStates(batch).includes('accepted'))return 'displayed';
 if(batchStates(batch).includes('cancelled'))return 'ended_or_cancelled';
 if(batchStates(batch).includes('waiting'))return 'available_in_app';
 return 'unknown';
};
const schedules=(row,channel)=>batches(row).slice(0,20).map(batch=>({
 ...(channel==='whatsapp'&&uuid(batch.id)?{batch_id:batch.id}:{}),due_at:instant(batch.due_at),cancelled_at:instant(batch.cancelled_at),states:batchStates(batch),
 configured_at:instant(batch.configured_at),sent_at:instant(batch.sent_at),
 origin:['publish','schedule','recurring'].includes(batch.origin)?batch.origin:null,
 delivery_status:channel==='app'?appStatus(batch):campaignStatus(batch),message_count:count(batch.message_count),receipt_count:count(batch.receipt_count),
 group_count:count(batch.group_count),group_names:[...new Set((Array.isArray(batch.group_names)?batch.group_names:[])
 .filter(value=>typeof value==='string'&&value.trim()).map(label))].slice(0,100),
 ...(channel==='whatsapp'?{whatsapp_result:projectWhatsAppResult(batch)}:{})
}));
const recurrenceDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/.test(value);

export function createCampaignReader({publishableKey,sessionFor,request=fetch,profile=testProfile,channels=['whatsapp'],appRecurrences=false,operationHandoff=false}){
 if(!publishableKey||typeof sessionFor!=='function')throw Error('Incomplete campaign reader configuration');
 return async (principal,operation,input={})=>{
  if(principal?.environment!==profile.name||principal.campaignAdmin!==true||
   !principal.scopes?.includes('campaigns:read')||!uuid(principal.ownerId))
   throw Error('FORBIDDEN');
  const channel=input.channel;
  if(!['app','whatsapp'].includes(channel)||!channels.includes(channel)||!['list_campaigns','get_campaign','get_publication_content','list_authorized_assets','review_library_material','list_destinations','get_app_campaign_report','review_publication_schedule','prepare_operation_handoff','get_operation_result','duplicate_publication_draft','copy_campaign_channel_draft','review_commercial_publication'].includes(operation))
   throw Error('CAPABILITY_UNAVAILABLE');
  const handoff=operation==='prepare_operation_handoff',operationResult=operation==='get_operation_result';
  const duplicate=operation==='duplicate_publication_draft',copy=operation==='copy_campaign_channel_draft';
  if(duplicate||copy){
   if(!operationHandoff||profile.name!=='test'||!principal.scopes.includes('campaigns:drafts')||(duplicate&&channel!=='whatsapp'))
    throw Error('CAPABILITY_UNAVAILABLE');
   if(input.confirmed!==true||!uuid(input.request_id)||!uuid(input.campaign_id)||(duplicate&&!uuid(input.publication_id)))
    throw Error('INVALID_INPUT');
  }
  const recurringHandoff=handoff&&input.action==='recurrence';
  const batchHandoff=handoff&&input.action==='schedule_batch';
  const operationalFields={
   replace_schedule:{batch_id:uuid,new_local:value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)},
   pause:{expected_enabled:value=>value===true},resume:{expected_enabled:value=>value===false},
   retry:{batch_id:uuid,destination_selector:value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)}
  };
  const operationFields=handoff&&Object.hasOwn(operationalFields,input.action)?operationalFields[input.action]:null;
  if(handoff&&Object.keys(operationalFields).flatMap(key=>Object.keys(operationalFields[key]))
   .some(key=>Object.hasOwn(input,key)&&!(operationFields&&Object.hasOwn(operationFields,key))))throw Error('INVALID_INPUT');
  if(handoff||operationResult){
   if(!operationHandoff||profile.name!=='test'||channel!=='whatsapp'||!principal.scopes.includes('campaigns:drafts'))
    throw Error('CAPABILITY_UNAVAILABLE');
   if(handoff&&(!uuid(input.campaign_id)||(batchHandoff
    ? input.weekly_rule!==undefined||input.publication_id!==undefined||!Array.isArray(input.publication_ids)||input.publication_ids.length<2||
      input.publication_ids.length>30||!input.publication_ids.every(uuid)||new Set(input.publication_ids.map(id=>id.toLowerCase())).size!==input.publication_ids.length
    : input.publication_ids!==undefined||!uuid(input.publication_id)||
      (recurringHandoff?!input.weekly_rule||typeof input.weekly_rule!=='object'||Array.isArray(input.weekly_rule)
       : input.weekly_rule!==undefined||(!operationFields&&!['schedule','publish'].includes(input.action)||operationFields&&Object.entries(operationFields).some(([key,validate])=>!validate(input[key])) ))))||
      operationResult&&!uuid(input.preview_id))throw Error('INVALID_INPUT');
  }
  const proposal=operation==='review_publication_schedule';
  if(proposal&&(channel!=='whatsapp'||!uuid(input.publication_id)||!Array.isArray(input.scheduled_at)||input.scheduled_at.length>60))throw Error('INVALID_INPUT');
  const report=operation==='get_app_campaign_report';
  if(report&&channel!=='app')throw Error('CAPABILITY_UNAVAILABLE');
  if(report&&(Object.keys(input).some(k=>!['channel','campaign_id','publication_id'].includes(k))||(input.publication_id!==undefined&&!uuid(input.publication_id))))throw Error('INVALID_INPUT');
  const commercial=operation==='review_commercial_publication';
  if(commercial&&(!operationHandoff||profile.name!=='test'||channel!=='whatsapp'||
   !principal.scopes.includes('campaigns:drafts')))throw Error('CAPABILITY_UNAVAILABLE');
  if(commercial&&(!uuid(input.publication_id)||typeof input.scheduled!=='boolean'))throw Error('INVALID_INPUT');
  const listing=operation==='list_campaigns',content=operation==='get_publication_content',assets=operation==='list_authorized_assets',destinations=operation==='list_destinations';
  const library=operation==='review_library_material';
  if(library&&(channel!=='whatsapp'||!uuid(input.material_id)||Object.keys(input).some(k=>!['channel','material_id'].includes(k))))throw Error('INVALID_INPUT');
  if(!listing&&!assets&&!destinations&&!library&&!operationResult&&!uuid(input.campaign_id))throw Error('INVALID_INPUT');
  if(content&&!uuid(input.publication_id))throw Error('INVALID_INPUT');
  if(assets&&(!['product','document','community'].includes(input.kind)||(input.search!==undefined&&(typeof input.search!=='string'||input.search.length>100))))throw Error('INVALID_INPUT');
  if(destinations&&channel!=='whatsapp')throw Error('CAPABILITY_UNAVAILABLE');
  const limit=input.limit??20,offset=input.offset??0;
  if(input.include_recurrences!==undefined&&typeof input.include_recurrences!=='boolean')throw Error('INVALID_INPUT');
  if(input.include_recurrences&&(listing||(channel==='app'&&!appRecurrences)))throw Error('CAPABILITY_UNAVAILABLE');
  if(!Number.isSafeInteger(offset)||offset<0||offset>10000||
    (input.state!==undefined&&(!listing||!states.includes(input.state))))throw Error('INVALID_INPUT');
  if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw Error('INVALID_INPUT');

  const token=await sessionFor(principal.id,principal.ownerId);
  if(!token)throw Error('AUTH_REQUIRED');
  const headers={apikey:publishableKey,Authorization:'Bearer '+token};
  const options={headers,redirect:'manual'};
  const identity=await request(profile.supabaseOrigin+'/auth/v1/user',{...options,signal:AbortSignal.timeout(5000)});
  if(!identity.ok||(await identity.json()).id!==principal.ownerId)throw Error('FORBIDDEN');
  if(library){
   return reviewLibraryMaterial(input.material_id,async(endpoint,body)=>{
    const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/'+endpoint,{...options,signal:AbortSignal.timeout(5000),method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(response.status===403||response.status===404)throw Error('NOT_FOUND_OR_FORBIDDEN');
    if(!response.ok)throw Error('UPSTREAM_UNAVAILABLE');
    return response.json();
   });
  }
  if(handoff||operationResult){
   const p_data=handoff?{campaign_id:input.campaign_id,...(batchHandoff?{publication_ids:input.publication_ids}:{publication_id:input.publication_id}),action:input.action,...Object.fromEntries(Object.keys(operationFields||{}).map(key=>[key,input[key]])),...(recurringHandoff?{weekly_rule:input.weekly_rule}:{})}:{id:input.preview_id};
   const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/neo_campaign_operation_browser_v1',{
    ...options,signal:AbortSignal.timeout(5000),method:'POST',headers:{...headers,'Content-Type':'application/json'},
    body:JSON.stringify({p_phase:handoff?'preview':'status',p_data})
   });
   if(response.status===403||response.status===404)throw Error('NOT_FOUND_OR_FORBIDDEN');
   if(!response.ok)throw Error('UPSTREAM_UNAVAILABLE');
   const value=await response.json();
   if(handoff){
    if(!uuid(value?.id))throw Error('UPSTREAM_UNAVAILABLE');
    return {preview_id:value.id,state:'pending',instruction:'Abra a publicação no editor WhatsApp de Teste e use o código em Agendar → Revisar código. Confira e confirme diretamente no editor.'};
   }
   if(!['pending','expired','registered','cancelled','paused','resumed'].includes(value?.state))throw Error('UPSTREAM_UNAVAILABLE');
   if(value.publications!==undefined){
    if(value.state!=='registered'||!Array.isArray(value.publications)||value.publications.length<(uuid(value.series_id)?1:2)||
     value.publications.length>30||value.publications.some(item=>!uuid(item?.publication_id)||!uuid(item.batch_id)||item.state!=='registered'))
     throw Error('UPSTREAM_UNAVAILABLE');
    return {state:value.state,...(uuid(value.series_id)?{series_id:value.series_id}:{}),publications:value.publications.map(({publication_id,batch_id,state})=>({publication_id,batch_id,state}))};
   }
   return {state:value.state,...(uuid(value.batch_id)?{batch_id:value.batch_id}:{})};
  }
  const prefix=channel==='app'?'app_':'';
  const rpc=async(action,p_data,weekly=false)=>{
   const result=await request(profile.supabaseOrigin+'/rest/v1/rpc/'+(weekly?'neo_campaign_weekly_v1':'neo_campaign_central_v1'),{
    ...options,signal:AbortSignal.timeout(5000),method:'POST',headers:{...headers,'Content-Type':'application/json'},
    body:JSON.stringify({p_action:action,p_data})
   });
   if(result.status===403||result.status===404)throw Error('NOT_FOUND_OR_FORBIDDEN');
   if(!result.ok)throw Error('UPSTREAM_UNAVAILABLE');
   return result.json();
  };
  if(duplicate||copy){
   const value=await rpc(duplicate?'duplicate':'copy_channel',{
    channel,campaign_id:input.campaign_id,request_id:input.request_id,confirmed:true,
    ...(duplicate?{publication_id:input.publication_id,planned_local:''}:{})
   });
   if(duplicate){
    if(value?.editor_id!==input.request_id||!Number.isInteger(value.revision)||value.revision<1)throw Error('UPSTREAM_UNAVAILABLE');
    return {state:'draft',campaign_id:input.campaign_id,channel,publication_id:value.editor_id};
   }
   const target=channel==='app'?'whatsapp':'app';
   if(!uuid(value?.campaign_id)||value.channel!==target)throw Error('UPSTREAM_UNAVAILABLE');
   return {state:'draft',campaign_id:value.campaign_id,channel:target};
  }
  if(assets||destinations){
   const endpoint=assets?'neo_campaign_editor_v1':'neo_campaign_wa_sync';
   const body=assets?{p_action:'catalog',p_data:{kind:input.kind,search:input.search??''}}:{p_action:'catalog',p_id:null,p_data:{}};
   const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/'+endpoint,{...options,signal:AbortSignal.timeout(5000),method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
   if(response.status===403||response.status===404)throw Error('NOT_FOUND_OR_FORBIDDEN');
   if(!response.ok)throw Error('UPSTREAM_UNAVAILABLE');
   const rows=await response.json();
   if(!Array.isArray(rows))throw Error('UPSTREAM_UNAVAILABLE');
   return assets?{items:rows.filter(v=>uuid(v?.id)&&typeof v.label==='string').slice(0,30).map(v=>({id:v.id,label:label(v.label),kind:input.kind})),limit:30}:
    {items:await Promise.all(rows.filter(v=>typeof v?.name==='string'&&['eligible','stale'].includes(v.state)).slice(0,100).map(async v=>({name:label(v.name),state:v.state,
     ...(v.state==='eligible'&&typeof v.id==='string'&&v.id?{selector:await destinationSelector(profile.name,principal.ownerId,v.id)}:{})}))),selection_limit:30};
  }
  const data=await rpc(prefix+(listing?'list':'get'),listing?{offset}:{campaign_id:input.campaign_id});
  if(listing){
   if(!Array.isArray(data))throw Error('UPSTREAM_UNAVAILABLE');
   const items=[];
   let examined=0;
   for(const row of data){
    examined++;
    if(uuid(row?.campaign_id)&&(!input.state||sumState(row)===input.state))items.push(summary(row,channel));
    if(items.length>=limit)break;
   }
   const next=offset+examined;
   return {items,next_offset:next<=10000&&(examined<data.length||data.length===50)?next:null};
  }
  if(data?.deleted_at)throw Error('NOT_FOUND_OR_FORBIDDEN');
  if(data?.campaign_id!==input.campaign_id||!Array.isArray(data.publications))throw Error('UPSTREAM_UNAVAILABLE');
  const publications=data.publications.filter(row=>uuid(row?.id)&&!row.deleted_at);
  if(report){
   if(input.publication_id&&!publications.some(p=>p.id===input.publication_id))throw Error('NOT_FOUND_OR_FORBIDDEN');
   const response=await request(profile.supabaseOrigin+'/rest/v1/rpc/neo_campaign_app_summary_mcp_v1',{
    ...options,signal:AbortSignal.timeout(5000),method:'POST',headers:{...headers,'Content-Type':'application/json'},
    body:JSON.stringify({p_data:{campaign_id:input.campaign_id,publication_id:input.publication_id??null}})
   });
   if(response.status===403||response.status===404)throw Error('NOT_FOUND_OR_FORBIDDEN');
   if(!response.ok)throw Error('UPSTREAM_UNAVAILABLE');
   return projectAppReport(await response.json(),profile.name,input.campaign_id,input.publication_id??null);
  }
  if(commercial){
   if(!Object.hasOwn(data,'deleted_at')||data.archived_at)throw Error('CAPABILITY_UNAVAILABLE');
   const pub=publications.find(row=>row.id===input.publication_id);
   if(!pub||!Number.isSafeInteger(pub.revision)||pub.revision<1)throw Error('NOT_FOUND_OR_FORBIDDEN');
   const result=await rpc('product_preview',{campaign_id:input.campaign_id,publication_id:pub.id,
    revision:pub.revision,scheduled:input.scheduled});
   if(result?.preview_valid!==true)return {state:'unavailable',revision:pub.revision,messages:[]};
   const messages=result.preview?.messages;
   if(!Array.isArray(messages)||!messages.length||messages.length>12||
    messages.some(message=>!['album','image','file','link','text','product'].includes(message?.kind)))
    throw Error('UPSTREAM_UNAVAILABLE');
   const safeText=value=>typeof value==='string'?value.slice(0,4000).split('\n')
    .filter(line=>!/(?:\/storage\/v1\/|[?&](?:token|signature|apikey|x-amz-[^=]*)=)/i.test(line)).join('\n'):'';
   return {state:'preview',revision:pub.revision,messages:messages.map(message=>({
    kind:message.kind,body:safeText(message.body),
    captions:Array.isArray(message.album_items)?message.album_items.slice(0,4).map(item=>safeText(item?.text)):[]
   }))};
  }
  if(content||proposal){
   // New operation is fail-closed until the native deleted_at marker is present.
   if(!Object.hasOwn(data,'deleted_at'))throw Error('CAPABILITY_UNAVAILABLE');
   const pub=publications.find(row=>row.id===input.publication_id);
   if(!pub)throw Error('NOT_FOUND_OR_FORBIDDEN');
   // The WhatsApp AI-only load is checked under the native parent/publication locks.
   // Historical manual loads remain unchanged; no fallback on an unavailable RPC.
   const value=await rpc(channel==='whatsapp'?'connect_ai_load':prefix+'load',{campaign_id:input.campaign_id,publication_id:pub.id});
   if(value?.channel!==channel||value.editor_id!==(pub.editor_id??pub.id)||value.revision!==pub.revision||!Array.isArray(value.draft?.blocks))throw Error('UPSTREAM_UNAVAILABLE');
   const draft=value.draft;
   if(proposal){
    if(data.archived_at||data.paused_at||pub.legacy_dispatch||!Array.isArray(pub.batches)||pub.batches.length)
     throw Error('CAPABILITY_UNAVAILABLE');
    const groups=await request(profile.supabaseOrigin+'/rest/v1/rpc/neo_campaign_wa_sync',{
     ...options,signal:AbortSignal.timeout(5000),method:'POST',headers:{...headers,'Content-Type':'application/json'},
     body:JSON.stringify({p_action:'catalog',p_id:null,p_data:{}})
    });
    if(!groups.ok)throw Error('UPSTREAM_UNAVAILABLE');
    const rows=await groups.json();
    if(!Array.isArray(rows)||!Array.isArray(draft.groups)||!draft.groups.length||
     !draft.groups.every(id=>typeof id==='string'&&rows.some(row=>row?.id===id&&row.state==='eligible')))
     throw Error('CAPABILITY_UNAVAILABLE');
    const scheduledAt=input.scheduled_at.map(value=>typeof value==='string'&&
     /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)&&
     instant(value)===value.replace(/Z$/,'.000Z')?Date.parse(value):NaN);
    try{
     const result=await preparePublicationProposal({environment:profile.name,actorId:principal.ownerId,
      campaignId:input.campaign_id,publicationId:pub.id,channel,revision:value.revision,draft,destinationIds:draft.groups,scheduledAt,weeklyCount:input.weekly_count,status:'draft'});
     return {...result,status:'proposal_only'};
    }catch(error){
     if(error.message==='INVALID_PROPOSAL')throw Error('INVALID_INPUT');
     throw error;
    }
   }
   const projection=projectEditorialDraft(draft,channel);
   const field=(v,max)=>typeof v==='string'?v.slice(0,max):null;
   return {campaign_id:input.campaign_id,publication_id:pub.id,channel,revision:value.revision,title:label(draft.title),
    planned_local:field(draft.planned_local,32),timezone:field(draft.timezone,64),
    editable_draft:!data.archived_at&&!pub.legacy_dispatch&&Array.isArray(pub.batches)&&pub.batches.length===0&&projection.omitted_or_unsupported_blocks===0,
    ...projection};
  }
  const history=(Array.isArray(data.events)?data.events:[]).slice(0,30)
   .filter(event=>typeof event?.event==='string').map(event=>({event:label(event.event),recorded_at:instant(event.recorded_at)}));
  let recurrences=null;
  if(input.include_recurrences){
   const series=channel==='whatsapp'?await rpc('list',{campaign_id:input.campaign_id},true):await rpc('app_repeat_list',{campaign_id:input.campaign_id});
   if(!Array.isArray(series))throw Error('UPSTREAM_UNAVAILABLE');
   recurrences=series.filter(row=>uuid(row?.id)).slice(0,20).map(row=>({
    id:row.id,state:label(row.state),configured_at:instant(row.configured_at),
    timezone:channel==='whatsapp'?'America/Sao_Paulo':null,
    dates:(Array.isArray(row.dates)?row.dates:[]).filter(recurrenceDate).slice(0,60)
   }));
  }
  return {campaign:summary(detailSummary(data,publications,channel),channel),publications:publications.slice(offset,offset+limit)
   .map(row=>({id:row.id,title:label(row.title),revision:Number.isSafeInteger(row.revision)?row.revision:null,schedules:schedules(row,channel)})),
   next_offset:offset+limit<publications.length&&offset+limit<=10000?offset+limit:null,history,recurrences};
 };
}
