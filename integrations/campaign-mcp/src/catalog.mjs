import {publicationGuideSchema} from './publication-guide.mjs';
import draft from '../contracts/tools.v1.draft.json' with {type:'json'};

const environment={type:'string',enum:['test','production']};
const strings={type:'array',items:{type:'string'}};
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
export const version='1.0.0-preview.8';
const outputs={
 get_publication_guide:publicationGuideSchema,
 get_capabilities:object({environment,contract_version:{const:version},enabled_tools:strings,restrictions:strings,
  media_transfer:object({protocol:{const:'http_binary'},channel:{const:'whatsapp'},ticket_path:{const:'/mcp/media/tickets'},
   mime_types:strings,draft_revision:{const:0}})},['environment','contract_version','enabled_tools','restrictions']),
 get_brand_context:object({brand_version:{type:'string'},name:{const:'NeoPep'},editorial_rules:strings})
};
export const tools=draft.tools.filter(tool=>Object.hasOwn(outputs,tool.name)).map(tool=>({
 name:tool.name,description:tool.description,inputSchema:tool.inputSchema,outputSchema:outputs[tool.name],
 annotations:tool.annotations
}));
export const scopeByTool=new Map(tools.map(tool=>[tool.name,'campaigns:read']));

const state={enum:['archived','paused','needs_attention','scheduled','in_progress','draft','active','unknown']};
const channel={enum:['app','whatsapp']};
const nullableString={type:['string','null']};
const nullableInteger={type:['integer','null']};
const campaign=object({id:{type:'string'},title:{type:'string'},state,channel,next_at:nullableString,archived_at:nullableString,paused_at:nullableString});
const selection={channel,limit:{type:'integer',minimum:1,maximum:50},offset:{type:'integer',minimum:0,maximum:10000}};
const deliveryStatus={enum:['unknown','cancelled','queued','scheduled','in_progress','needs_attention','partially_accepted','accepted','accepted_with_receipt','delivered','server_ack','send_error','partial','uncertain','video_conversion_failed','paused_previous_421','deadline_reached','checking_connection','reconnecting','connection_ready','computer_offline','authentication_required','connection_delayed','displayed','ended_or_cancelled','available_in_app']};
const waMetrics={delivery_count:nullableInteger,server_ack_count:nullableInteger,send_error_count:nullableInteger,blocked_count:nullableInteger,video_conversion_count:nullableInteger};
const waResult=object({...waMetrics,deadline_reached:{type:['boolean','null']},group_results:{type:['array','null'],items:object({name:nullableString,status:deliveryStatus,message_count:nullableInteger,...waMetrics,delivered_at:nullableString,failed_at:nullableString})},group_results_truncated:{type:['boolean','null']}});
const schedule=object({batch_id:{type:'string',format:'uuid'},due_at:nullableString,cancelled_at:nullableString,states:strings,configured_at:nullableString,sent_at:nullableString,origin:nullableString,delivery_status:deliveryStatus,message_count:nullableInteger,receipt_count:nullableInteger,group_count:nullableInteger,group_names:strings,whatsapp_result:waResult},['due_at','cancelled_at','states','configured_at','sent_at','origin','delivery_status','message_count','receipt_count','group_count','group_names']);
const publication=object({id:{type:'string'},title:{type:'string'},revision:nullableInteger,
 schedules:{type:'array',items:schedule}});
export const campaignTools=['list_campaigns','get_campaign'].map(name=>{
 const listing=name==='list_campaigns';
 const source=draft.tools.find(tool=>tool.name===name);
 return {
  name,description:listing?'Listar campanhas do titular no ambiente conectado, incluindo estado e próximo horário disponível.':
   'Consultar campanha, publicações, grupos conhecidos, datas de configuração e envio e histórico. Use include_recurrences=true para consultar recorrências. WhatsApp: delivered confirma entrega a pelo menos um destinatário por mensagem; server_ack é recebimento pelo servidor, accepted/accepted_with_receipt são aceite sem confirmação de entrega. whatsapp_result informa prazo, contadores e resultados por grupo quando registrados. Nenhum status comprova leitura.',
  annotations:source.annotations,
  inputSchema:{
   type:'object',additionalProperties:false,
   required:listing?['channel']:['channel','campaign_id'],
   properties:listing?{...selection,state}:{...selection,campaign_id:{type:'string',format:'uuid'},include_recurrences:{type:'boolean'}}
  },
  outputSchema:listing?object({items:{type:'array',items:campaign},next_offset:nullableInteger}):
   object({campaign,publications:{type:'array',items:publication},next_offset:nullableInteger,
    history:{type:'array',items:object({event:{type:'string'},recorded_at:nullableString})},
    recurrences:{type:['array','null'],items:object({id:{type:'string'},state:{type:'string'},configured_at:nullableString,timezone:nullableString,dates:strings})}})
 };
});

const readAnnotation={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false};
const nullableBoolean={type:['boolean','null']};
const gallery=object({version:{const:1},album_native:{type:'boolean'},photos:{type:'array',items:object({position:{type:'integer'},source:{enum:['gallery','custom']},caption:nullableString})}});
const appSettings=object({audience:{enum:['all','plan','segment','users',null]},target_count:nullableInteger,popup_enabled:nullableBoolean,push_requested:nullableBoolean,priority:nullableInteger,frequency_hours:nullableInteger,max_views:nullableInteger,weekdays:{type:['array','null'],items:{type:'integer'}},opens_at:nullableString,closes_at:nullableString,ends_local:nullableString});
const assetKind={enum:['product','document','community']};
campaignTools.push(
 {name:'get_app_campaign_report',description:'Consultar totais agregados de público, visualizações, cliques e push da campanha App ou publicação. Teste informa somente pop-up de homologação; push e cliques indisponíveis ficam nulos. Aceite push não comprova entrega. Nunca retorna nomes, e-mails, contas ou histórico individual.',annotations:readAnnotation,
 inputSchema:{type:'object',additionalProperties:false,required:['channel','campaign_id'],properties:{channel:{enum:['app']},campaign_id:{type:'string',format:'uuid'},publication_id:{type:'string',format:'uuid'}}},
 outputSchema:object({environment,campaign_id:{type:'string'},publication_id:nullableString,eligible:nullableInteger,not_viewed:nullableInteger,views:nullableInteger,viewers:nullableInteger,eligible_viewers:nullableInteger,clickers:nullableInteger,push:{anyOf:[{type:'null'},object({accepted:nullableInteger,failed:nullableInteger,unavailable:nullableInteger,unauthorized:nullableInteger,pending:nullableInteger})]},report_scope:{enum:['official','test_popup_only']}})},
 {name:'get_publication_content',description:'Ler conteúdo editorial e revisão da publicação do titular. Retorna texto, rótulos e tipos, não caminhos de mídia ou URLs privadas. Depende do gate de exclusão nativo.',annotations:readAnnotation,
 inputSchema:{type:'object',additionalProperties:false,required:['channel','campaign_id','publication_id'],properties:{channel,campaign_id:{type:'string',format:'uuid'},publication_id:{type:'string',format:'uuid'}}},
 outputSchema:object({campaign_id:{type:'string'},publication_id:{type:'string'},channel,revision:{type:'integer'},title:{type:'string'},planned_local:nullableString,timezone:nullableString,editable_draft:{type:'boolean'},omitted_or_unsupported_blocks:{type:'integer'},app_settings:{anyOf:[{type:'null'},appSettings]},blocks:{type:'array',items:object({id:{type:'string'},type:{enum:['text','image','file','link','product','document','community','product_draft']},text:nullableString,label:nullableString,name:nullableString,album_id:{type:'string',format:'uuid'},general_caption_mode:{enum:['separate','first','last']},layout:{enum:['caption','separate']},product_gallery:gallery,has_attachment:{type:'boolean'},has_link:{type:'boolean'}},['id','type','text','label','name','has_attachment','has_link'])}})},
 {name:'list_authorized_assets',description:'Consultar catálogo autorizado do editor (Loja, Biblioteca e Comunidade), até 30 referências. Não retorna fotos, conteúdo dos membros, preço, credenciais ou arquivos privados. Nenhuma vinculação é realizada.',annotations:readAnnotation,
 inputSchema:{type:'object',additionalProperties:false,required:['channel','kind'],properties:{channel,kind:assetKind,search:{type:'string',maxLength:100}}},
 outputSchema:object({items:{type:'array',items:object({id:{type:'string'},label:{type:'string'},kind:assetKind})},limit:{const:30}})},
 {name:'review_library_material',description:'Consultar as permissões atuais de compartilhamento de um material da Biblioteca escolhido no catálogo. Informa capa + link, autorização de prévia e original, sem baixar ou anexar arquivos. Autorização não confirma prévia pronta nem executor habilitado.',annotations:readAnnotation,
 inputSchema:object({channel:{enum:['whatsapp']},material_id:{type:'string',format:'uuid'}}),
 outputSchema:object({material_id:{type:'string'},cover_link:{const:true},attachments:{type:'array',items:object({position:{type:'integer'},kind:{enum:['video','pdf','image','other']},size_bytes:{type:'integer'},sharing_mode:{enum:['cover','preview','original','inherit']},member_download:{type:'boolean'},preview_authorized:{type:'boolean'},original_authorized:{type:'boolean'}})},status:{const:'authorization_only'}})},
 {name:'list_destinations',description:'Consultar nomes e disponibilidade de grupos WhatsApp da conexão vigente do administrador. Não retorna JID, contatos, telefones ou membros; seleção e envio não são realizados.',annotations:readAnnotation,
 inputSchema:{type:'object',additionalProperties:false,required:['channel'],properties:{channel:{enum:['whatsapp']}}},
 outputSchema:object({items:{type:'array',items:object({name:{type:'string'},state:{enum:['eligible','stale']},selector:{type:'string',pattern:'^[a-f0-9]{64}$'}},['name','state'])},selection_limit:{const:30}})}
);

campaignTools.push({
 name:'review_publication_schedule',
 description:'Revisa horários e grupos já selecionados de um rascunho WhatsApp autorizado. Gera fingerprint sem confirmar, publicar ou criar agendamentos. Use datas UTC em YYYY-MM-DDTHH:mm:ssZ; a prévia é em America/Sao_Paulo.',
 annotations:readAnnotation,
 inputSchema:object({channel:{enum:['whatsapp']},campaign_id:{type:'string',format:'uuid'},
  publication_id:{type:'string',format:'uuid'},scheduled_at:{type:'array',maxItems:60,items:{type:'string'}},weekly_count:{type:'integer',minimum:2,maximum:60}},
  ['channel','campaign_id','publication_id','scheduled_at']),
 outputSchema:object({fingerprint:{type:'string'},timezone:{const:'America/Sao_Paulo'},revision:{type:'integer'},
  channel:{const:'whatsapp'},destination_count:{type:'integer'},schedule:strings,
  mode:{enum:['scheduled','immediate']},status:{const:'proposal_only'}})
});

const operationId={type:'string',format:'uuid'};
const recurrenceTime={type:'string',pattern:'^([01][0-9]|2[0-3]):[0-5][0-9]$'};
const weeklyRule={...object({start:{type:'string',format:'date'},end:{type:'string',format:'date'},
 frequency:{enum:['weekly','daily']},time:recurrenceTime,
 day_times:{type:'object',minProperties:1,maxProperties:7,propertyNames:{pattern:'^[0-6]$'},additionalProperties:recurrenceTime},
 times:{type:'array',items:recurrenceTime,uniqueItems:true,minItems:1,maxItems:8},
 days:{type:'array',items:{type:'integer',minimum:0,maximum:6},uniqueItems:true,minItems:1,maxItems:7},
 count:{type:'integer',minimum:1,maximum:24}},['start','end','count']),
 oneOf:[{required:['time'],not:{anyOf:[{required:['times']},{required:['day_times']}]}},
  {required:['times'],not:{anyOf:[{required:['time']},{required:['day_times']}]}},
  {required:['days','day_times'],properties:{frequency:{const:'weekly'}},not:{anyOf:[{required:['time']},{required:['times']}]}}],
 anyOf:[{required:['days']},{required:['frequency'],properties:{frequency:{const:'daily'}}}]};
campaignTools.push(
 {name:'prepare_operation_handoff',description:'Prepara revisão no editor de Teste para publicação, agenda, substituição, pausa, retomada ou recuperação por destino. A publicação rica aceita arquivos e álbuns JPEG vinculados a tickets validados, conforme a disponibilidade nativa.',
 annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false},
 inputSchema:{...object({channel:{enum:['whatsapp']},campaign_id:operationId,publication_id:operationId,
  publication_ids:{type:'array',items:operationId,uniqueItems:true,minItems:2,maxItems:30},
  weekly_rule:weeklyRule,batch_id:operationId,new_local:{type:'string',pattern:'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'},
  expected_enabled:{type:'boolean'},destination_selector:{type:'string',pattern:'^[a-f0-9]{64}$'},
  action:{enum:['schedule','publish','schedule_batch','recurrence','replace_schedule','pause','resume','retry']}},['channel','campaign_id','action']),
  oneOf:[{properties:{action:{enum:['schedule','publish']}},required:['publication_id'],not:{anyOf:[{required:['publication_ids']},{required:['weekly_rule']}]}},
   {properties:{action:{const:'schedule_batch'}},required:['publication_ids'],not:{anyOf:[{required:['publication_id']},{required:['weekly_rule']}]}},
   {properties:{action:{const:'recurrence'}},required:['publication_id','weekly_rule'],not:{required:['publication_ids']}},
   {properties:{action:{const:'replace_schedule'}},required:['publication_id','batch_id','new_local']},
   {properties:{action:{enum:['pause','resume']}},required:['publication_id','expected_enabled']},
   {properties:{action:{const:'retry'}},required:['publication_id','batch_id','destination_selector']}]},
 outputSchema:object({preview_id:operationId,state:{const:'pending'},instruction:{type:'string'}})},
 ...['duplicate_publication_draft','copy_campaign_channel_draft'].map(name=>({
  name,description:name==='duplicate_publication_draft'?'Duplica uma publicação como rascunho sem agendamento.':'Copia uma campanha para o outro canal exclusivamente como rascunhos.',
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  inputSchema:object({channel:{enum:name==='duplicate_publication_draft'?['whatsapp']:['app','whatsapp']},
   campaign_id:operationId,request_id:operationId,confirmed:{const:true},
   ...(name==='duplicate_publication_draft'?{publication_id:operationId}:{})}),
  outputSchema:object({state:{const:'draft'},campaign_id:operationId,channel:{enum:['app','whatsapp']},publication_id:operationId},['state','campaign_id','channel'])
 })),
 {name:'get_operation_result',description:'Consulta o resultado registrado na confirmação do titular. Registro de lote não implica entrega.',
 annotations:readAnnotation,inputSchema:object({channel:{enum:['whatsapp']},preview_id:operationId}),
 outputSchema:object({state:{enum:['pending','expired','registered','cancelled','paused','resumed']},batch_id:operationId,series_id:operationId,publications:{type:'array',maxItems:30,items:object({publication_id:operationId,batch_id:operationId,state:{const:'registered'}})}},['state'])}
);

campaignTools.push({
 name:'review_commercial_publication',
 description:'Consulta a prévia comercial nativa do rascunho WhatsApp no Teste. Retorna preços, links e legendas quando presentes na composição autorizada.',
 annotations:readAnnotation,
 inputSchema:object({channel:{enum:['whatsapp']},campaign_id:operationId,publication_id:operationId,scheduled:{type:'boolean'}}),
 outputSchema:object({state:{enum:['preview','unavailable']},revision:{type:'integer'},
  messages:{type:'array',items:object({kind:{enum:['album','image','file','link','text','product']},body:{type:'string'},captions:strings})}})
});
