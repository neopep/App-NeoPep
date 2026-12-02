// Final catalog/guide reconciliation, after rich/control patch.
export function patchProductionConsolidation(source){
 const replace=(a,z)=>{if(source.split(a).length!==2)throw Error('Consolidation anchor mismatch: '+a.slice(0,100));source=source.replace(a,()=>z)};
 // Preserve legacy scope discovery for existing tools. App upload is only advertised
 // in its expanded schema to a principal that has fresh App-rich permission.
 replace('...mediaTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE])),',
 '...mediaTools.map(t=>withOAuth(appTicketAllowed&&t.name==="create_upload_ticket"?productionMediaTicketTools(mediaOriginals,true)[0]:t,[READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE])),');
 // Do not issue a receipt to an unprivileged connection. Ensure App-only and
 // critical-only grants receive the guide receipt when an authorized tool needs it.
 replace('(writes.length||operationTools.some(t=>t.name.startsWith("prepare_")))&&guideReceipts?.issue',
 '(writes.length||mediaWrites.length||appWrites.length||richTools.length||retainedTools.length||batchTools.some(t=>!t.annotations?.readOnlyHint)||operationTools.some(t=>t.name.startsWith("prepare_")))&&guideReceipts?.issue');
 replace('      draft_blocks: 32,','      draft_blocks: 32,\n      app_rich_blocks:12,');
 replace('draft_blocks: { const: 32 }, text_limit:', 'draft_blocks: { const: 32 }, app_rich_blocks: { const: 12 }, text_limit:');
 replace('var guideVersion = "2026-11-27.3";', 'var guideVersion = "2026-12-02.1";');
 const anchor='    return result2({ content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });';
 replace(anchor,`    if(params.name==="get_capabilities"){
      value.restrictions=[
       "Canais de leitura habilitados: "+readChannels.join(", ")+". Apenas operações autorizadas no catálogo enabled_tools.",
       "Rascunho, reserva de mídia, cópia e configuração não publicam nem agendam; confirmação crítica ocorre no editor autenticado com TOTP.",
       "Recibo de comando Windows ou aceite não comprova reconexão, publicação ou entrega."
      ];
      if(mediaWrites.length)value.restrictions.push("Tickets WhatsApp"+(appTicketAllowed?" e App":"")+"; stored significa mídia armazenada e validada, não anexada.");
      if(richTools.length)value.restrictions.push("App rico: até 12 blocos; configuração de público agregado, pop-up e push permanece inativa.");
      if(retainedTools.length)value.restrictions.push("Cópia retida exige prévia, fingerprint e confirmação. Galeria/capa por referência não são cópia visual idêntica.");
      if(batchTools.length)value.restrictions.push("Lotes textuais e recorrência proposta não disparam campanhas.");
      if(windowsTools.some(t=>!t.annotations?.readOnlyHint))value.restrictions.push("Controle Connect exige autorização específica, dispositivo/vínculo e confirmação.");
    }
    if(params.name==="get_publication_guide"&&appTicketAllowed)value.operations.push({name:"transferir_arquivo_app",requires:["create_upload_ticket","get_upload_ticket","save_app_rich_publication"],available:true,rules:["Canal app, ticket do mesmo bloco, publicação e revisão. Novo arquivo usa ticketId; bloco anterior usa keep. Nenhuma ativação."]});
`+anchor);
 return source;
}
