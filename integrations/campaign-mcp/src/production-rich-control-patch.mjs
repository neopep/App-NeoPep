// Apply after retained copy patch; App rich and Windows have independent gates.
export function patchProductionRichControl(source){
 const replace=(a,z)=>{if(source.split(a).length!==2)throw Error('Rich/control anchor mismatch: '+a.slice(0,100));source=source.replace(a,()=>z)};
 replace('function createHandler({ retainedCopyOptions, operationOptions,','function createHandler({ appRichOptions, controlOptions, retainedCopyOptions, operationOptions,');
 replace('  const allowedOrigins = new Set(origins);','  const appRichTools=appRichOptions?createProductionAppRichTools({...appRichOptions,guideVersion,receipts:guideReceipts}):undefined;\n  const controlTools=controlOptions?createProductionConnectControlTools(controlOptions):undefined;\n  const allowedOrigins = new Set(origins);');
 replace('    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites,...appWrites,...batchTools,...operationTools,...retainedTools];',
 '    const richTools=appRichTools?await appRichTools.listTools(principal):[];\n    const windowsTools=controlTools?await controlTools.listTools(principal):[];\n    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites,...appWrites,...batchTools,...operationTools,...retainedTools,...richTools,...windowsTools];');
 replace('...appTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,appScope])),...batchTools,...operationTools,...retainedTools];',
 '...appTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,appScope])),...batchTools,...operationTools,...retainedTools,...richTools,...windowsTools];');
 replace('    if(retainedCopyTools?.handles(params.name)){',`    const extraRuntime=appRichTools?.handles(params.name)?appRichTools:controlTools?.handles(params.name)?controlTools:null;
    if(extraRuntime){
      try{const data=await extraRuntime.callTool(principal,params.name,args);return result2({content:[{type:"text",text:JSON.stringify(data)}],structuredContent:data})}
      catch(e){const known=["FORBIDDEN","INVALID_COMMAND","INVALID_DRAFT","GUIDE_REFRESH_REQUIRED","DRAFT_LOCKED","REVISION_CONFLICT","REQUEST_CONFLICT","DRAFT_NOT_CONFIRMED","COMMAND_NOT_CONFIRMED","UPSTREAM_UNAVAILABLE"];return result2({isError:true,content:[{type:"text",text:known.includes(e?.message)?e.message:"UPSTREAM_UNAVAILABLE"}]})}
    }
    if(retainedCopyTools?.handles(params.name)){`);
 replace('    if(retainedTools.length&&params.name==="get_publication_guide"){',`    if((richTools.length||windowsTools.length)&&params.name==="get_publication_guide"){
      value.operations.push(...[...richTools,...windowsTools].map(t=>({name:t.name,requires:[t.name],available:true,rules:[t.description]})));
    }
    if(retainedTools.length&&params.name==="get_publication_guide"){`);
 replace('      } else if (p === "/environment/retained-copy") {',`      } else if (p === "/environment/app-rich") {
        if(profile2.name!=="production"||env22.NEO_CONNECT_AI_APP_RICH!=="1")return Response.json(false);
        const [row]=await sql\`select drafts_enabled,media_enabled,app_read_enabled,app_drafts_enabled,app_rich_drafts_enabled from neo_private.connect_ai_environment where project_ref=\${profile2.project}\`;
        result2=!!row&&Object.values(row).every(v=>v===true);
      } else if (p === "/environment/windows-control") {
        if(profile2.name!=="production"||env22.NEO_CONNECT_AI_WINDOWS_CONTROL!=="1")return Response.json(null);
        const [row]=await sql\`select windows_control_enabled,critical_control_enabled from neo_private.connect_ai_environment where project_ref=\${profile2.project}\`;
        result2=row?{read:row.windows_control_enabled===true,control:row.windows_control_enabled===true&&row.critical_control_enabled===true&&env22.NEO_CONNECT_AI_CRITICAL_OAUTH==="1"}:null;
      } else if (p === "/environment/retained-copy") {`);
 replace('  const retainedEnabled=await retainedGate();','  const retainedEnabled=await retainedGate();\n  const richGate=async()=>profile2.name==="production"&&enableMedia&&enableApp&&env22.NEO_CONNECT_AI_APP_RICH==="1"&&await call("environment/app-rich",{}).catch(()=>false)===true;\n  const richEnabled=await richGate();');
 replace('appRichEnabled:retainedEnabled','appRichEnabled:richEnabled');
 // App-specific upload authorization is separated from the WhatsApp-only editor.
 replace('productionMediaTicketTools(mediaOriginals),','productionMediaTicketTools(mediaOriginals,false),');
 replace('    const mediaWrites = [READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE].every(s=>principal.scopes.includes(s)) ? mediaTools : [];',
 `    const appTicketAllowed=appRichTools&&(await appRichTools.listTools(principal)).length>0;
    const mediaWrites = [READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE].every(s=>principal.scopes.includes(s)) ? mediaTools.map(t=>appTicketAllowed&&t.name==="create_upload_ticket"?productionMediaTicketTools(mediaOriginals,true)[0]:t) : [];`);
 replace('dispatchProductionMediaTicket(mediaRuntime,principal,params.name,args,guideVersion,guideReceipts,mediaOriginals);','dispatchProductionMediaTicket(mediaRuntime,principal,params.name,args,guideVersion,guideReceipts,mediaOriginals,Boolean(appTicketAllowed));');
 // ChatGPT attachment adapter now requires both exact origin and path allowlists.
 replace('let origins; try{origins=JSON.parse(env22.NEO_CONNECT_AI_CHAT_FILE_ORIGINS||"[]")}catch{origins=[]} mediaRuntime.chatFile=createProductionChatFileUpload({enabled:true,approvedOrigins:origins,',
 'let origins,paths; try{origins=JSON.parse(env22.NEO_CONNECT_AI_CHAT_FILE_ORIGINS||"[]");paths=JSON.parse(env22.NEO_CONNECT_AI_CHAT_FILE_PATHS||"{}")}catch{origins=[];paths={}} mediaRuntime.chatFile=createProductionChatFileUpload({enabled:true,approvedOrigins:origins,approvedPaths:paths,');
 replace('  return createHandler({ retainedCopyOptions,operationOptions,batchOptions,appRuntime,appCopy,mediaRuntime, mediaOriginals:',`  const freshSession=async(p,required)=>{
    const c=await call("connection/read",{id:p.id});
    if(c?.id!==p.id||c.ownerId!==p.ownerId||c.environment!==profile2.name||c.resource!==profile2.resource||c.revokedAt||
     !Number.isFinite(c.expiresAt)||c.expiresAt<=Date.now()||!required.every(s=>p.scopes?.includes(s)&&c.scopes?.includes(s)))return null;
    const token=await call("session/read",{id:p.id,ownerId:p.ownerId});
    if(!token)return null;
    const v=await verify(token,"inspect",{id:p.id});
    return v?.ownerId===p.ownerId&&v.data?.id===p.id&&!v.data.revoked_at&&required.every(s=>v.data.scopes?.includes(s))?token:null;
  };
  const rpcExtra=async(p,name,args,required)=>{
    const token=await freshSession(p,required);if(!token)throw Error("FORBIDDEN");
    const res=await request(profile2.supabaseOrigin+"/rest/v1/rpc/"+name,{method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
      headers:{apikey:env22.NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(args)});
    if(!res.ok){const v=await res.json().catch(()=>null);throw Error({"42501":"FORBIDDEN","40001":"REVISION_CONFLICT","23505":"REQUEST_CONFLICT","55000":"DRAFT_LOCKED","22023":"INVALID_DRAFT"}[v?.code]||"UPSTREAM_UNAVAILABLE")}
    return res.json();
  };
  const richScopes=[READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE,APP_SCOPE];
  const appRichOptions=richEnabled?{enabled:true,authorizeCurrent:async p=>await richGate()&&Boolean(await freshSession(p,richScopes)),
   rpc:async(p,name,args)=>{
    if(!await richGate()||!(name==="neo_connect_ai_app_rich_draft_v1"&&["save","configure"].includes(args.p_action)||name==="neo_connect_ai_app_read_v1"&&["get","load"].includes(args.p_action)||name==="neo_campaign_central_v1"&&args.p_action==="app_load"))throw Error("FORBIDDEN");
    return rpcExtra(p,name,args,richScopes);
   }}:undefined;
  const windowsGate=()=>call("environment/windows-control",{}).catch(()=>null);
  const controlOptions=profile2.name==="production"&&env22.NEO_CONNECT_AI_WINDOWS_CONTROL==="1"?{
   enabled:true,authorizeCurrent:async p=>(await windowsGate())?.read===true&&Boolean(await freshSession(p,[READ_SCOPE])),
   authorizeControl:async p=>(await windowsGate())?.control===true&&Boolean(await freshSession(p,[READ_SCOPE,"connect:control"])),
   rpc:async(p,name,args)=>{
    const read=["diagnostics","groups","command_status"].includes(args.p_action),g=await windowsGate();
    if(name!=="neo_connect_ai_windows_v1"||!g?.read||(!read&&(!g.control||!["reconnect","sync_groups"].includes(args.p_action))))throw Error("FORBIDDEN");
    return rpcExtra(p,name,args,read?[READ_SCOPE]:[READ_SCOPE,"connect:control"]);
   }}:undefined;
  return createHandler({ appRichOptions,controlOptions,retainedCopyOptions,operationOptions,batchOptions,appRuntime,appCopy,mediaRuntime, mediaOriginals:`);
 return 'import {createProductionAppRichTools} from "./production-app-rich-tools.mjs";\nimport {createProductionConnectControlTools} from "./production-connect-control-tools.mjs";\n'+source;
}
