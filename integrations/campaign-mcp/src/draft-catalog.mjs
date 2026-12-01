import {guideVersion} from './publication-guide.mjs';
// Write tools are advertised only to Teste connections with an explicit drafts grant.
const id={type:'string',format:'uuid'},channel={enum:['app','whatsapp']},text={type:'string',minLength:1,maxLength:2000},title={type:'string',minLength:1,maxLength:120};
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const item=properties=>({type:'array',minItems:1,maxItems:6,items:obj(properties)});
const batch=items=>({type:'array',minItems:1,maxItems:6,items});
const captionText={type:'string',maxLength:1000};
const referenceSelector=obj({id,type:{enum:['product','document']},search:{type:'string',minLength:1,maxLength:100}});
const additionBlocks=mediaHttp=>batch({oneOf:[obj({id,text}),obj({id,albumId:id,text:captionText}),obj({id,text:captionText,reference:referenceSelector}),
 ...(mediaHttp?[obj({id,mediaTicketId:id,text:captionText,albumId:id},['id','mediaTicketId','text'])]:[])]});
const result=obj({publicationId:id,status:{enum:['draft_saved_or_reused','not_confirmed']},revision:{type:'integer'},error:{type:'string'}},['publicationId','status']);
const outputs=obj({campaignId:id,channel,results:{type:'array',items:result}});
const receiptField={type:'string',maxLength:78,description:'Comprovante temporário guide_receipt de get_publication_guide, vinculado à conexão.'};
const guideField={type:'string',const:guideVersion,description:'Versão retornada por get_publication_guide; consulte antes de escrever.'};
const revision={type:'integer',minimum:1};
const caption=obj({blockId:id,mode:{enum:['caption','separate','none']},text:{type:'string',maxLength:2000},separateBlockId:id},['blockId','mode']);
const revisionItem={publicationId:id,requestId:id,revision};
const albumEdit=obj({albumId:id,items:{type:'array',minItems:2,maxItems:4,items:obj({id,text:{type:'string',maxLength:1000}})}});
const composition=obj({orderedIds:{type:'array',minItems:1,maxItems:32,uniqueItems:true,items:id},textBlocks:{type:'array',maxItems:32,items:obj({id,text})},references:{type:'array',maxItems:6,items:obj({blockId:id,id,type:{enum:['product','document']},search:{type:'string',minLength:1,maxLength:100},caption:captionText},['blockId','id','type','search'])}},['orderedIds']);
const appSettingsEdit=obj({audience:{enum:['all','plan','segment','users']},targets:{type:'array',uniqueItems:true,maxItems:20,items:{type:'string',maxLength:40}},
 priority:{type:'integer',minimum:0,maximum:100},
 frequency_hours:{type:'integer',minimum:1,maximum:8760},max_views:{type:'integer',minimum:1,maximum:100},
 weekdays:{type:'array',minItems:1,maxItems:7,uniqueItems:true,items:{type:'integer',minimum:0,maximum:6}},
 opens_at:{type:'string',maxLength:5},closes_at:{type:'string',maxLength:5},ends_local:{type:'string',maxLength:16}},[]);
const destinationSelection={type:'array',maxItems:30,uniqueItems:true,items:{type:'string',pattern:'^[a-f0-9]{64}$'}};
const productGallery=obj({blockId:id,productId:id,generalCaption:obj({id,text:captionText}),photos:{type:'array',minItems:1,maxItems:12,
 items:{oneOf:[obj({index:{type:'integer',minimum:0,maximum:11},caption:captionText},['index']),
  obj({existingIndex:{type:'integer',minimum:0,maximum:11},caption:captionText},['existingIndex'])]} }},
 ['blockId','productId','photos']);
const updateItem={oneOf:[obj({...revisionItem,edits:item({id,text})}),obj({...revisionItem,mediaCaption:caption}),obj({...revisionItem,albumEdit}),obj({...revisionItem,composition}),obj({...revisionItem,appSettings:appSettingsEdit}),obj({...revisionItem,destinations:destinationSelection}),obj({...revisionItem,productGallery})]};
const annotations={readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false};
export const buildDraftTools=(mediaHttp=false)=>[
 {name:'create_campaign_draft',description:'Cria campanha em rascunho exclusivamente no Teste. Não envia nem agenda. Reutilize requestId em tentativas.',inputSchema:obj({channel,title,requestId:id,guideVersion:guideField,guideReceipt:receiptField}),outputSchema:obj({campaignId:id,channel,status:{const:'draft_created_or_reused'}}),annotations},
 {name:'add_publications',description:'Adiciona até seis publicações em rascunho. Referências WhatsApp usam IDs do catálogo autorizado para produto ou capa + link da Biblioteca, sem anexar o original. Álbum WhatsApp usa IDs de JPEGs privados já existentes e validados pelo servidor. plannedLocal é sugestão de horário, não agenda. Retorna resultado individual; reutilize IDs em tentativas.',inputSchema:obj({channel,campaignId:id,guideVersion:guideField,guideReceipt:receiptField,items:batch(obj({publicationId:id,requestId:id,title,blocks:additionBlocks(mediaHttp),plannedLocal:{type:'string',maxLength:16}},['publicationId','requestId','title','blocks']))}),outputSchema:outputs,annotations},
 {name:'update_publications',description:'Edita texto, ordem e composição de rascunho; no WhatsApp, também edita legendas. Exige revisão atual e ID de bloco; preserva outros campos. Conflitos exigem nova leitura.',inputSchema:obj({channel,campaignId:id,guideVersion:guideField,guideReceipt:receiptField,items:batch(updateItem)}),outputSchema:outputs,annotations}
];

export const draftTools=buildDraftTools();
