// Candidate v25 patch. OAuth/UI explicit App consent must be integrated before enabling gates.
export function patchProductionAppDrafts(source){
 const once=(a,b)=>{if(source.split(a).length!==2)throw Error('unexpected anchor '+a.slice(0,80));source=source.replace(a,b)};
 once('function createHandler({ mediaRuntime,','function createHandler({ appRuntime, appCopy = false, mediaRuntime,');
 once('  const allowedOrigins = new Set(origins);','  const appScope="campaigns:app-drafts";\n  const appTools=environment2==="production"&&appRuntime&&guideReceipts?.verify?productionAppTools(appCopy):[];\n  const allowedOrigins = new Set(origins);');
 once('    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites];','    const appWrites=[READ_SCOPE,DRAFT_SCOPE,appScope].every(s=>principal.scopes.includes(s))?appTools:[];\n    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites,...appWrites];');
 once('...mediaTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE]))];','...mediaTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE])),...appWrites.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,appScope]))];');
 once('    const draft = writes.find((tool) => tool.name === params.name);',`    if (appTools.some(t=>t.name===params.name)) {
      if(!appWrites.some(t=>t.name===params.name))return result2({isError:true,content:[{type:"text",text:"Autorizacao especifica do App necessaria."}]});
      try { const data=await appRuntime(principal,params.name,args,guideVersion,guideReceipts);return result2({content:[{type:"text",text:JSON.stringify(data)}],structuredContent:data}); }
      catch(e){const known=["FORBIDDEN","AUTH_REQUIRED","INVALID_DRAFT","GUIDE_REFRESH_REQUIRED","DRAFT_LOCKED","REVISION_CONFLICT","REQUEST_CONFLICT","DRAFT_NOT_CONFIRMED"];return result2({isError:true,content:[{type:"text",text:known.includes(e?.message)?e.message:"UPSTREAM_UNAVAILABLE"}]});}
    }
    const draft = writes.find((tool) => tool.name === params.name);`);
 once('    return result2({ content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });','    if(appWrites.length && params.name==="get_capabilities") value.restrictions.push("Rascunhos App textuais neutros autorizados. Sem ativacao de popup, push, audiencia, agendamento ou envio.");\n    if(appWrites.length && params.name==="get_publication_guide") value.operations.push({name:"rascunhos_app",requires:["create_app_campaign_draft","add_app_text_publication","edit_app_text_publication"],available:true,rules:["Somente textos, revisao atual e rascunhos neutros. Nao altere configuracoes de entrega."]},{name:"duplicar_texto_entre_canais",requires:["copy_text_campaign_channel"],available:appWrites.some(t=>t.name==="copy_text_campaign_channel"),rules:["Apenas campanhas textuais neutras, com confirmacao explicita, sem agenda ou destinos."]});\n    return result2({ content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });');
 once('      } else if (p === "/consent/claim") {','      } else if (p === "/environment/app-drafts") {\n        const [row]=await sql`select drafts_enabled,app_read_enabled,app_drafts_enabled from neo_private.connect_ai_environment where project_ref=${profile2.project}`;\n        result2=profile2.name==="production"&&row?.drafts_enabled===true&&row?.app_read_enabled===true&&row?.app_drafts_enabled===true;\n      } else if (p === "/environment/copy-text") {\n        const [row]=await sql`select copy_text_enabled from neo_private.connect_ai_environment where project_ref=${profile2.project}`;\n        result2=profile2.name==="production"&&row?.copy_text_enabled===true;\n      } else if (p === "/consent/claim") {');
 once('  return createHandler({ mediaRuntime, mediaOriginals:',`  const appEnabled=enableDrafts&&enableAppRead&&env22.NEO_CONNECT_AI_APP_DRAFTS==="1"&&await call("environment/app-drafts",{}).catch(()=>false)===true;
  const appCopy=appEnabled&&env22.NEO_CONNECT_AI_COPY_TEXT==="1"&&await call("environment/copy-text",{}).catch(()=>false)===true;
  const appSession=async(id,ownerId)=>{
    const c=await call("connection/read",{id});
    if(c?.id!==id||c.ownerId!==ownerId||c.environment!==profile2.name||c.resource!==profile2.resource||c.revokedAt||!Number.isFinite(c.expiresAt)||c.expiresAt<=Date.now()||![READ_SCOPE,DRAFT_SCOPE,"campaigns:app-drafts"].every(s=>c.scopes?.includes(s)))return null;
    const token=await call("session/read",{id,ownerId});if(!token)return null;
    const checked=await verify(token,"inspect",{id});
    if(checked?.ownerId!==ownerId||checked.data?.id!==id||checked.data.revoked_at||![READ_SCOPE,DRAFT_SCOPE,"campaigns:app-drafts"].every(s=>checked.data.scopes?.includes(s)))return null;
    return token;
  };
  const appRuntime=appEnabled?createProductionAppDrafts({enabled:true,copyEnabled:appCopy,sessionFor:appSession,authorizeCurrent:async p=>await call("environment/app-drafts",{}).catch(()=>false)===true&&Boolean(await appSession(p.id,p.ownerId)),publishableKey:env22.NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY,request}):undefined;
  return createHandler({ appRuntime,appCopy,mediaRuntime, mediaOriginals:`);
 return 'import {createProductionAppDrafts,productionAppTools} from "./production-app-drafts.mjs";\n'+source;
}
