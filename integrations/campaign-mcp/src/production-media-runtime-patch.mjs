// Reproducible exact-anchor patch for Production candidate v21, not a generic build.
export function patchProductionMediaRuntime(source) {
 const once=(a,b)=>{if(source.split(a).length!==2)throw Error('unexpected anchor: '+a.slice(0,100));source=source.replace(a,b)};
 once('function createHandler({ authorize =','function createHandler({ mediaRuntime, mediaOriginals = false, authorize =');
 once('  const allowedOrigins = new Set(origins);','  const mediaChallenge = authHeader + (metadataUrl ? ", " : " ") + \'error="insufficient_scope", scope="campaigns:read campaigns:drafts campaigns:media"\';\n  const mediaTools = environment2 === "production" && mediaRuntime && guideReceipts?.verify ? productionMediaTicketTools(mediaOriginals) : [];\n  const allowedOrigins = new Set(origins);');
 once('    if (path !== "/mcp") return json({ error: "NOT_FOUND" }, 404);','    if (mediaRuntime && path.startsWith("/media/v1/")) return mediaRuntime.handler(request);\n    if (path !== "/mcp") return json({ error: "NOT_FOUND" }, 404);');
 once('    const available = [...tools, ...nativeReads, ...writes];','    const mediaWrites = [READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE].every(s=>principal.scopes.includes(s)) ? mediaTools : [];\n    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites];');
 once('...nativeWrites.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE]))];','...nativeWrites.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE])),...mediaTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE]))];');
 once('    const draft = writes.find((tool) => tool.name === params.name);',`    if (mediaTools.some(t=>t.name===params.name)) {
      if (!mediaWrites.some(t=>t.name===params.name)) return result2({isError:true,content:[{type:"text",text:"Autorize midias de Producao."}],_meta:{"mcp/www_authenticate":[mediaChallenge]}});
      try {
        const data=await dispatchProductionMediaTicket(mediaRuntime,principal,params.name,args,guideVersion,guideReceipts,mediaOriginals);
        return result2({content:[{type:"text",text:JSON.stringify(data)}],structuredContent:data});
      } catch(e) {
        const allowed=["FORBIDDEN","INVALID_MEDIA","GUIDE_REFRESH_REQUIRED","AUTH_REQUIRED","MEDIA_NOT_VERIFIED","TICKET_NOT_AVAILABLE","UPLOAD_UNCERTAIN"];
        return result2({isError:true,content:[{type:"text",text:allowed.includes(e?.message)?e.message:"UPSTREAM_UNAVAILABLE"}]});
      }
    }
    const draft = writes.find((tool) => tool.name === params.name);`);
 once('    return result2({ content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });',`    if (mediaWrites.length && params.name === "get_capabilities") value.restrictions.push("Tickets de midia autorizados para WhatsApp; transferencia binaria por cliente autenticado. Nao anexa ao editor nesta etapa. Nenhum agendamento ou disparo.");
    if (mediaWrites.length && params.name === "get_publication_guide") value.operations.push({name:"transferir_arquivo",requires:["create_upload_ticket","get_upload_ticket"],available:true,rules:["Ticket vinculado a campanha, publicacao, bloco e revisao. Cliente autenticado transfere bytes via PUT /media/v1/tickets/{ticketId}/content; confirme stored via get_upload_ticket. Stored nao significa anexado ao rascunho. Nao invente bytes, URLs ou IDs."]});
    return result2({ content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });`);
 once('  return createHandler({ environment: profile2.name, oauth, consent, authorize, readChannels, writeDraft, guideReceipts:',`  const mediaRuntime = enableMedia ? createProductionMediaRuntime({profile:profile2,env:env22,enabled:enableMedia,call,verify,authorize,request}) : undefined;
  return createHandler({ mediaRuntime, mediaOriginals: env22.NEO_CONNECT_AI_PRODUCTION_ORIGINALS === "1", environment: profile2.name, oauth, consent, authorize, readChannels, writeDraft, guideReceipts:`);
 return 'import {createProductionMediaRuntime,productionMediaTicketTools,dispatchProductionMediaTicket} from "./production-media-runtime.mjs";\n'+source;
}
