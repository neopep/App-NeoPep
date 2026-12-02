// Candidate source transform for the Production v27 composition. Apply to an isolated bundle copy.
export function patchProductionBatch(source) {
  function replace(anchor, replacement) {
    if (source.split(anchor).length !== 2) throw Error('Unexpected Production batch anchor: ' + anchor.trim().slice(0, 90));
    source = source.replace(anchor, () => replacement);
  }

  replace('function createHandler({ appRuntime,', 'function createHandler({ batchOptions, appRuntime,');
  replace(
    '  const allowedOrigins = new Set(origins);',
    `  const batchRuntime = batchOptions ? createProductionBatch({...batchOptions,guideVersion,receipts:guideReceipts}) : undefined;
  const allowedOrigins = new Set(origins);`
  );
  replace(
    '    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites,...appWrites];',
    `    const batchTools = batchRuntime ? await batchRuntime.listTools(principal) : [];
    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites,...appWrites,...batchTools];`
  );
  replace(
    '...appTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,appScope]))];',
    '...appTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,appScope])),...batchTools];'
  );
  replace(
    '    if (appTools.some(t=>t.name===params.name)) {',
    `    if (batchRuntime?.handles(params.name)) {
      try {
        const data = await batchRuntime.callTool(principal, params.name, args);
        return result2({content:[{type:"text",text:JSON.stringify(data)}],structuredContent:data});
      } catch (error) {
        const known = ["FORBIDDEN","AUTH_REQUIRED","INVALID_BATCH_INPUT","INVALID_DRAFT","GUIDE_REFRESH_REQUIRED","DRAFT_LOCKED","REVISION_CONFLICT","REQUEST_CONFLICT","BATCH_RESULT_UNCERTAIN","PREVIEW_NOT_CONFIRMED","PLAN_CHECKPOINT_INVALID","PLAN_CHUNK_CHANGED","UPSTREAM_UNAVAILABLE"];
        return result2({isError:true,content:[{type:"text",text:known.includes(error?.message)?error.message:"UPSTREAM_UNAVAILABLE"}]});
      }
    }
    if (appTools.some(t=>t.name===params.name)) {`
  );
  const result = '    return result2({ content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });';
  replace(result, `    if (batchTools.length && params.name === "get_publication_guide") {
      value.operations.push(...batchTools.map(tool => ({
        name:tool.name,requires:[tool.name],available:true,rules:[tool.description]
      })));
    }
    if (batchTools.length && params.name === "get_capabilities") {
      value.restrictions.push("Lotes salvam apenas rascunhos textuais. Planos usam um checkpoint por lote. Prévias não agendam nem verificam destinos.");
    }
` + result);
  replace(
    '      } else if (p === "/environment/app-drafts") {',
    `      } else if (p === "/environment/batch-preview") {
        const [row] = await sql\`select drafts_enabled,text_batch_enabled,recurrence_preview_enabled,app_read_enabled,app_drafts_enabled from neo_private.connect_ai_environment where project_ref=\${profile2.project}\`;
        result2 = profile2.name === "production" && row ? row : null;
      } else if (p === "/environment/app-drafts") {`
  );
  replace(
    '  return createHandler({ appRuntime,appCopy,mediaRuntime, mediaOriginals:',
    `  const batchEnabled = profile2.name === "production" && enableDrafts && env22.NEO_CONNECT_AI_TEXT_BATCH === "1";
  const recurrenceEnabled = profile2.name === "production" && env22.NEO_CONNECT_AI_RECURRENCE_PREVIEW === "1";
  const checkpointSecret = env22.NEO_CONNECT_AI_BATCH_CHECKPOINT_KEY;
  const checkpointBytes = typeof checkpointSecret === "string" ? new TextEncoder().encode(checkpointSecret) : null;
  const checkpointKey = batchEnabled && checkpointBytes?.length >= 32
    ? await crypto.subtle.importKey("raw", checkpointBytes, {name:"HMAC",hash:"SHA-256"}, false, ["sign","verify"])
    : undefined;
  const batchOptions = batchEnabled || recurrenceEnabled ? {
    batchEnabled,previewEnabled:recurrenceEnabled,checkpointKey,
    publishableKey:env22.NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY,request,
    authorizeCurrent:async (principal, {feature, channel, scopes}) => {
      const gate = await call("environment/batch-preview", {});
      if (channel === "app" && (!enableAppRead || gate?.app_read_enabled !== true)) return false;
      if (feature === "preview" && gate?.recurrence_preview_enabled !== true) return false;
      if (feature === "batch" && (gate?.drafts_enabled !== true || gate.text_batch_enabled !== true ||
          (channel === "app" && (!enableApp || gate.app_drafts_enabled !== true)))) return false;
      const c = await call("connection/read", {id:principal.id});
      return c?.id === principal.id && c.ownerId === principal.ownerId && c.environment === profile2.name &&
        c.resource === profile2.resource && !c.revokedAt && Number.isFinite(c.expiresAt) && c.expiresAt > Date.now() &&
        Array.isArray(c.scopes) && scopes.every(scope => c.scopes.includes(scope));
    },
    sessionFor:async (id, ownerId, {scopes}) => {
      const token = await call("session/read", {id,ownerId});
      if (!token) return null;
      const checked = await verify(token,"inspect",{id});
      return checked?.ownerId === ownerId && checked.data?.id === id && !checked.data.revoked_at &&
        Array.isArray(checked.data.scopes) && scopes.every(scope => checked.data.scopes.includes(scope)) ? token : null;
    }
  } : undefined;
  return createHandler({ batchOptions,appRuntime,appCopy,mediaRuntime, mediaOriginals:`
  );
  return 'import {createProductionBatch} from "./production-batch.mjs";\n' + source;
}
