// MCP-facing native draft operations. Exposed only alongside media gates.
const id={type:'string',format:'uuid'}, text={type:'string',maxLength:1000};
const obj=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const target={campaignId:id,publicationId:id,requestId:id};
const guide={guideVersion:{type:'string'},guideReceipt:{type:'string'}};
const revision={type:'integer',minimum:1};
const media=obj({id,text,mediaTicketId:id,albumId:id},['id','text','mediaTicketId']);
const reference=obj({id,text,reference:obj({id,type:{const:'document'},search:{type:'string',minLength:1,maxLength:100}})});
const plain=obj({id,text:{type:'string',minLength:1,maxLength:2000}});
const list=(items,minItems=1,maxItems=6)=>({type:'array',items,minItems,maxItems});
const result=obj({publicationId:id,revision,status:{const:'draft_saved_or_reused'}});
function tool(name,description,inputSchema){return {name,description,inputSchema,outputSchema:result,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}};}
export const productionMediaEditorTools=[
 tool('create_media_publication_draft','Cria publicação em rascunho WhatsApp em campanha existente, com tickets armazenados (revisão zero), textos ou documentos autorizados da Biblioteca. Não publica.',obj({...target,channel:{const:'whatsapp'},title:{type:'string',minLength:1,maxLength:120},blocks:list({anyOf:[plain,media,reference]}),...guide})),
 tool('attach_creatives','Acrescenta criativos de tickets armazenados ao rascunho WhatsApp existente na revisão indicada. Mantém blocos anteriores e não publica.',obj({...target,revision,blocks:list(media),...guide})),
 tool('edit_media_draft','Edita legenda individual, ordem de álbum ou composição de rascunho existente. Leia a revisão atual; não repita resultado incerto.',{...obj({...target,revision,mediaCaption:obj({blockId:id,mode:{enum:['caption','separate','none']},text:{type:'string',maxLength:2000},separateBlockId:id},['blockId','mode']),albumEdit:obj({albumId:id,items:list(obj({id,text}),2,4)}),composition:obj({orderedIds:list(id,1,32),textBlocks:list(plain,0,32)},['orderedIds']),...guide},[...Object.keys(target),'revision',...Object.keys(guide)]),oneOf:[{required:['mediaCaption']},{required:['albumEdit']},{required:['composition']}]})
];
export async function dispatchProductionMediaEditor(editor,p,name,args,guideVersion,receipts){
 const t=productionMediaEditorTools.find(x=>x.name===name);
 if(!editor||!t||!args||typeof args!=='object'||Array.isArray(args)||t.inputSchema.required.some(k=>!Object.hasOwn(args,k))||Object.keys(args).some(k=>!Object.hasOwn(t.inputSchema.properties,k)))throw Error('INVALID_DRAFT');
 if(args.guideVersion!==guideVersion||!await receipts?.verify(p,args.guideReceipt).catch(()=>false))throw Error('GUIDE_REFRESH_REQUIRED');
 const {guideVersion:unusedVersion,guideReceipt:unusedReceipt,...payload}=args;
 if(name==='create_media_publication_draft')return editor.create(p,payload);
 if(name==='attach_creatives')return editor.append(p,payload);
 return editor.edit(p,payload);
}
