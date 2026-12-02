// Compose after production-critical-oauth-v27-patch on verified v27 entry.
// Use the reviewed Codex media modules, not the older v27 copies.
export function patchProductionRetainedCopy(source){
 const replace=(a,z)=>{if(source.split(a).length!==2)throw Error('Retained copy anchor mismatch: '+a.slice(0,100));source=source.replace(a,()=>z)};
 replace('function createHandler({ operationOptions, batchOptions, appRuntime,','function createHandler({ retainedCopyOptions, operationOptions, batchOptions, appRuntime,');
 replace('  const allowedOrigins = new Set(origins);',
  '  const retainedCopyTools=retainedCopyOptions?createProductionRetainedCopyTools({...retainedCopyOptions,guideVersion,receipts:guideReceipts}):undefined;\n  const allowedOrigins = new Set(origins);');
 replace('    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites,...appWrites,...batchTools,...operationTools];',
  '    const retainedTools=retainedCopyTools?await retainedCopyTools.listTools(principal):[];\n    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites,...appWrites,...batchTools,...operationTools,...retainedTools];');
 replace('...batchTools,...operationTools];','...batchTools,...operationTools,...retainedTools];');
 replace('    if(operationRuntime?.handles(params.name)){',`    if(retainedCopyTools?.handles(params.name)){
      try{
        const data=await retainedCopyTools.callTool(principal,params.name,args);
        return result2({content:[{type:"text",text:JSON.stringify(data)}],structuredContent:data});
      }catch(error){
        const known=["FORBIDDEN","INVALID_COPY","GUIDE_REFRESH_REQUIRED","COPY_APPROVAL_REQUIRED","COPY_PREVIEW_UNAVAILABLE","COPY_RESULT_UNCERTAIN","COPY_RESERVATION_MISMATCH","RETAINED_COPY_UNAVAILABLE","MEDIA_NOT_VERIFIED","TICKET_NOT_AVAILABLE"];
        return result2({isError:true,content:[{type:"text",text:known.includes(error?.message)?error.message:"COPY_RESULT_UNCERTAIN"}]});
      }
    }
    if(operationRuntime?.handles(params.name)){`);
 replace('    if(operationTools.length&&params.name==="get_publication_guide"){',`    if(retainedTools.length&&params.name==="get_publication_guide"){
      value.operations.push(...retainedTools.map(t=>({name:t.name,requires:[t.name],available:true,rules:[t.description]})));
    }
    if(operationTools.length&&params.name==="get_publication_guide"){`);
 replace('      } else if (p === "/environment/batch-preview") {',`      } else if (p === "/environment/retained-copy") {
        if(profile2.name!=="production"||env22.NEO_CONNECT_AI_RETAINED_COPY!=="1"||env22.NEO_CONNECT_AI_APP_RICH!=="1")return Response.json(false);
        const [row]=await sql\`select drafts_enabled,media_enabled,app_read_enabled,app_drafts_enabled,app_rich_drafts_enabled,copy_rich_enabled,retained_copy_enabled
         from neo_private.connect_ai_environment where project_ref=\${profile2.project}\`;
        result2=!!row&&Object.values(row).every(v=>v===true);
      } else if (p === "/environment/batch-preview") {`);
 replace('  const mediaRuntime = enableMedia ? createProductionMediaRuntime({profile:profile2,env:env22,enabled:enableMedia,call,verify,authorize,request}) : undefined;',`  const retainedGate=async()=>profile2.name==="production"&&enableMedia&&enableApp&&env22.NEO_CONNECT_AI_RETAINED_COPY==="1"&&env22.NEO_CONNECT_AI_APP_RICH==="1"&&await call("environment/retained-copy",{}).catch(()=>false)===true;
  const retainedEnabled=await retainedGate();
  const mediaRuntime = enableMedia ? createProductionMediaRuntime({profile:profile2,env:env22,enabled:enableMedia,call,verify,authorize,request,appRichEnabled:retainedEnabled}) : undefined;
  const retainedCopyOptions=retainedEnabled&&mediaRuntime?.retainedCopy?{
    runtime:mediaRuntime.retainedCopy,
    authorizeCurrent:async p=>{
      if(!await retainedGate()||!await mediaRuntime.authorizeCurrent(p))return false;
      const required=[READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE,APP_SCOPE];
      const c=await call("connection/read",{id:p.id});
      if(c?.id!==p.id||c.ownerId!==p.ownerId||c.environment!==profile2.name||c.resource!==profile2.resource||c.revokedAt||
        !Number.isFinite(c.expiresAt)||c.expiresAt<=Date.now()||!required.every(s=>c.scopes?.includes(s)))return false;
      const token=await mediaRuntime.sessionFor(p.id,p.ownerId);
      if(!token)return false;
      const v=await verify(token,"inspect",{id:p.id});
      return v?.ownerId===p.ownerId&&v.data?.id===p.id&&!v.data.revoked_at&&required.every(s=>v.data.scopes?.includes(s));
    }
  }:undefined;`);
 replace('return createHandler({ operationOptions,batchOptions,appRuntime,appCopy,mediaRuntime, mediaOriginals:',
 'return createHandler({ retainedCopyOptions,operationOptions,batchOptions,appRuntime,appCopy,mediaRuntime, mediaOriginals:');
 return 'import {createProductionRetainedCopyTools} from "./production-retained-copy-tools.mjs";\n'+source;
}
// Restrict the Codex coordinator to the current retained-copy gate and all four scopes at every stage.
export function patchRetainedMediaRuntime(source){
 const anchor='  authorizeCurrent,transfer,rpc:async(p,name,data)=>{';
 if(source.split(anchor).length!==2)throw Error('retained media authorization anchor mismatch');
 return source.replace(anchor,`  authorizeCurrent:async p=>{
    if(!await authorizeCurrent(p)||!p.scopes?.includes('campaigns:app-drafts')||await call('environment/retained-copy',{}).catch(()=>false)!==true)return false;
    const c=await call('connection/read',{id:p.id});
    if(c?.id!==p.id||c.ownerId!==p.ownerId||c.environment!=='production'||c.resource!==profile.resource||c.revokedAt||
     !Number.isFinite(c.expiresAt)||c.expiresAt<=Date.now()||![...scopes,'campaigns:app-drafts'].every(s=>c.scopes?.includes(s)))return false;
    const token=await sessionFor(p.id,p.ownerId);
    if(!token)return false;
    const v=await verify(token,'inspect',{id:p.id});
    return v?.ownerId===p.ownerId&&v.data?.id===p.id&&!v.data.revoked_at&&[...scopes,'campaigns:app-drafts'].every(s=>v.data.scopes?.includes(s));
   },transfer,rpc:async(p,name,data)=>{`);
}
