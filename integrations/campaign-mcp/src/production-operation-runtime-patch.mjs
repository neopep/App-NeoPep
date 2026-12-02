// Compose after production-batch-patch.mjs, on the verified v27 entrypoint.
// The critical OAuth integration and its SQL migration are mandatory before enabling.
export function patchProductionOperationRuntime(source){
 const replace=(anchor,value)=>{
  if(source.split(anchor).length!==2)throw Error('Operation runtime anchor mismatch: '+anchor.slice(0,90));
  source=source.replace(anchor,()=>value);
 };
 replace('function createHandler({ batchOptions, appRuntime,','function createHandler({ operationOptions, batchOptions, appRuntime,');
 replace('  const allowedOrigins = new Set(origins);',
  '  const operationRuntime=operationOptions?createProductionOperationRuntime({...operationOptions,guideVersion,receipts:guideReceipts}):undefined;\n  const allowedOrigins = new Set(origins);');
 replace('    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites,...appWrites,...batchTools];',
  '    const operationTools=operationRuntime?await operationRuntime.listTools(principal):[];\n    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites,...appWrites,...batchTools,...operationTools];');
 replace('...appTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,appScope])),...batchTools];',
  '...appTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,appScope])),...batchTools,...operationTools];');
 replace('    if (batchRuntime?.handles(params.name)) {',`    if(operationRuntime?.handles(params.name)){
      try{
        const data=await operationRuntime.callTool(principal,params.name,args);
        return result2({content:[{type:"text",text:JSON.stringify(data)}],structuredContent:data});
      }catch(e){
        const known=["FORBIDDEN","INVALID_INPUT","GUIDE_REFRESH_REQUIRED","REVISION_CONFLICT","CAPABILITY_UNAVAILABLE","UPSTREAM_UNAVAILABLE"];
        return result2({isError:true,content:[{type:"text",text:known.includes(e?.message)?e.message:"UPSTREAM_UNAVAILABLE"}]});
      }
    }
    if (batchRuntime?.handles(params.name)) {`);
 replace('writes.length ? await guideReceipts.issue(principal) : null',
  '(writes.length||operationTools.some(t=>t.name.startsWith("prepare_")))&&guideReceipts?.issue ? await guideReceipts.issue(principal) : null');
 replace('    if (batchTools.length && params.name === "get_publication_guide") {',`    if(operationTools.length&&params.name==="get_publication_guide"){
      value.operations.push(...operationTools.map(t=>({name:t.name,requires:[t.name],available:true,rules:[t.description,"A confirmação ocorre exclusivamente no editor autenticado; recibo registrado não significa entrega."]})));
    }
    if(operationTools.length&&params.name==="get_capabilities"){
      value.restrictions.push("Operações críticas: somente propostas e consulta de recibos; revisão e confirmação no editor com TOTP. Nenhum disparo direto pelo MCP.");
    }
    if (batchTools.length && params.name === "get_publication_guide") {`);
 replace('  return createHandler({ batchOptions,appRuntime,appCopy,mediaRuntime, mediaOriginals:',`  const operationEnabled=profile2.name==="production"&&env22.NEO_CONNECT_AI_CRITICAL_OAUTH==="1"&&env22.NEO_CONNECT_AI_OPERATION_HANDOFF==="1";
  const operationOptions=operationEnabled?{
    enabled:true,appEnabled:enableAppRead,publishableKey:env22.NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY,request,
    sessionFor:async(p,required)=>{
      const c=await call("connection/read",{id:p.id});
      if(c?.id!==p.id||c.ownerId!==p.ownerId||c.environment!==profile2.name||c.resource!==profile2.resource||c.revokedAt||
        !Number.isFinite(c.expiresAt)||c.expiresAt<=Date.now()||!required.every(s=>c.scopes?.includes(s)))return null;
      const token=await call("session/read",{id:p.id,ownerId:p.ownerId});
      if(!token)return null;
      const claims=decodeJwt(token);
      if(claims.aal!=="aal1"||!Number.isFinite(claims.exp)||claims.exp*1000<=Date.now()||
        (Array.isArray(claims.amr)&&claims.amr.some(x=>["totp","mfa/totp"].includes(x?.method))))return null;
      const checked=await verify(token,"inspect",{id:p.id});
      if(checked?.ownerId!==p.ownerId||checked.data?.id!==p.id||checked.data.revoked_at||
        !required.every(s=>checked.data.scopes?.includes(s)))return null;
      return token;
    }
  }:undefined;
  return createHandler({ operationOptions,batchOptions,appRuntime,appCopy,mediaRuntime, mediaOriginals:`);
 // Guide receipt is not a write grant. Native writers continue to enforce their own scopes.
 replace('p.scopes?.includes("campaigns:read") && p.scopes?.includes("campaigns:drafts"), "valid");',
  'p.scopes?.includes("campaigns:read") && (p.scopes?.includes("campaigns:drafts")||p.scopes?.includes("campaigns:publish")||p.scopes?.includes("campaigns:manage")), "valid");');
 // Guide receipts must be available for critical-only grants without drafts.
 replace('guideReceipts: enableDrafts ? createGuideReceipts(csrfKey) : void 0',
  'guideReceipts: (enableDrafts||operationEnabled) ? createGuideReceipts(csrfKey) : void 0');
 return 'import {createProductionOperationRuntime} from "./production-operation-runtime.mjs";\n'+source;
}
