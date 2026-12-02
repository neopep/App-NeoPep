// Candidate composition on the exact v27 entrypoint; no deployment.
// Preserve legacy behavior unless critical OAuth is explicitly enabled.
export function patchProductionCriticalOAuth(source){
 const replace=(a,z)=>{if(source.split(a).length!==2)throw Error('Critical OAuth anchor mismatch: '+a.slice(0,100));source=source.replace(a,()=>z);};
 replace('enableMedia = false, enableApp = false }) {\n  if (new URL(issuer)', 'enableMedia = false, enableApp = false, criticalGates }) {\n  if (new URL(issuer)');
 replace('  const scopesSupported = [READ_SCOPE,...(drafts?[DRAFT_SCOPE]:[]),...(media?[MEDIA_SCOPE]:[]),...(app?[APP_SCOPE]:[])];',`  const policy=issuer==="https://connect.neopep.com.br"&&resource===issuer+"/mcp"&&criticalGates
    ?productionScopePolicy({...criticalGates,[DRAFT_SCOPE]:drafts,[MEDIA_SCOPE]:media,[APP_SCOPE]:app}):null;
  const normalize=value=>policy?policy.normalize(value):allowedScope(value,drafts,media,app);
  const registered=scopes=>Array.isArray(scopes)?normalize(scopes.join(" ")):null;
  const scopesSupported=policy?.supported??[READ_SCOPE,...(drafts?[DRAFT_SCOPE]:[]),...(media?[MEDIA_SCOPE]:[]),...(app?[APP_SCOPE]:[])];`);
 replace('    jwks,\n    // Call only behind',`    jwks,normalizeScope:normalize,
    consentAction:scope=>policy?.consent(scope)??(scope.split(" ").includes(APP_SCOPE)?(scope.split(" ").includes(MEDIA_SCOPE)?"approve_app_media":"approve_app_drafts"):scope.split(" ").includes(MEDIA_SCOPE)?"approve_media":scope.split(" ").includes(DRAFT_SCOPE)?"approve_drafts":"approve"),
    // Call only behind`);
 replace('!allowedScope(requestedScope, drafts, media, app)', '!normalize(requestedScope)');
 replace('connectionScope(identity.scopes ?? [READ_SCOPE], drafts, media, app) !== allowedScope(requestedScope, drafts, media, app)', 'registered(identity.scopes ?? [READ_SCOPE]) !== normalize(requestedScope)');
 replace('      await store.registerCode({','      const saved=await store.registerCode({');
 replace('        challenge,\n        expiresAt: Date.now() + 12e4\n      });\n      return code;', '        challenge,scope:normalize(requestedScope),\n        expiresAt: Date.now() + 12e4\n      });\n      if(saved===false)throw invalid2();\n      return code;');
 replace('fields.scope === void 0 ? null : allowedScope(fields.scope, drafts, media, app)', 'fields.scope === void 0 ? null : normalize(fields.scope)');
 replace('connectionScope(grant.scopes ?? [READ_SCOPE], drafts, media, app)', 'registered(grant.scopes ?? [READ_SCOPE])');
 replace('allowedScope(fields.scope, drafts, media, app) !== scope','normalize(fields.scope) !== scope');
 replace('  const app = drafts && issuer.metadata?.scopes_supported?.includes(APP_SCOPE);','  const app = drafts && issuer.metadata?.scopes_supported?.includes(APP_SCOPE);\n  const normalize=issuer.normalizeScope??(value=>allowedScope(value,drafts,media,app));');
 replace('!allowedScope(p.scope, drafts, media, app)','!normalize(p.scope)');
 replace('p.scope = allowedScope(p.scope, drafts, media, app);','p.scope = normalize(p.scope);');
 replace('(p.scope.split(" ").includes(APP_SCOPE) ? (p.scope.split(" ").includes(MEDIA_SCOPE)?"approve_app_media":"approve_app_drafts") : p.scope.split(" ").includes(MEDIA_SCOPE) ? "approve_media" : p.scope.includes(DRAFT_SCOPE) ? "approve_drafts" : "approve")','issuer.consentAction(p.scope)');
 replace('function createNeoSession({ publishableKey, request = fetch, profile: profile2 = testProfile }) {','function createNeoSession({ publishableKey, request = fetch, profile: profile2 = testProfile, criticalOAuth=false }) {');
 replace('{ id: id2 = null, clientId = null, label: label2 = null } = {}) => {\n    if (typeof token', '{ id: id2 = null, clientId = null, label: label2 = null, scopes=null } = {}) => {\n    const critical=action==="register_critical"&&profile2.name==="production"&&criticalOAuth===true&&Array.isArray(scopes);\n    if (typeof token');
 replace('|| !["list", "register", "register_drafts", "register_media", "register_app_drafts","register_app_media","inspect", "revoke"].includes(action)', '|| !critical&&!["list", "register", "register_drafts", "register_media", "register_app_drafts","register_app_media","inspect", "revoke"].includes(action)');
 replace('profile2.supabaseOrigin + "/rest/v1/rpc/neo_connect_ai_connections", {','profile2.supabaseOrigin + "/rest/v1/rpc/"+(critical?"neo_connect_ai_register_critical_v1":"neo_connect_ai_connections"), {');
 replace('body: JSON.stringify({ p_action: action, p_id: id2, p_client: clientId, p_label: label2 })','body: JSON.stringify(critical?{p_client:clientId,p_label:label2,p_scopes:scopes}:{p_action:action,p_id:id2,p_client:clientId,p_label:label2})');
 // Critical-only grants must be recognized even if editorial drafts are disabled.
 // In Production always read persisted scopes; otherwise a disabled critical grant
 // could be treated as an old read-only grant during refresh.
 replace('profile2.name === "production" && env22.NEO_CONNECT_AI_DRAFTS === "1" ? await sql`select id,owner_id,client_id,expires_at,revoked_at,to_json(scopes) as scopes',
  'profile2.name === "production" ? await sql`select id,owner_id,client_id,expires_at,revoked_at,to_json(scopes) as scopes');
 replace('  __name2(readSession, "readSession");\n  return {',`  __name2(readSession, "readSession");
  const criticalCandidate=profile2.name==="production"&&env22.NEO_CONNECT_AI_CRITICAL_OAUTH==="1";
  const hasCritical=scopes=>Array.isArray(scopes)&&scopes.some(s=>["campaigns:manage","campaigns:publish","connect:control"].includes(s));
  async function criticalPolicy(){
    if(!criticalCandidate)return null;
    const [row]=await sql\`select drafts_enabled,app_read_enabled,app_drafts_enabled,critical_manage_enabled,critical_publish_enabled,critical_control_enabled from neo_private.connect_ai_environment where project_ref=\${profile2.project}\`;
    if(!row)throw Error("CRITICAL_GATE_UNAVAILABLE");
    const drafts=env22.NEO_CONNECT_AI_DRAFTS==="1"&&row.drafts_enabled===true;
    const media=drafts&&env22.NEO_CONNECT_AI_MEDIA==="1"&&(await (await createProductionMediaBrokerGate({profile:profile2,env:env22,sql,getConnection,readSession,verify})("/environment/media",{})).json())===true;
    return {[DRAFT_SCOPE]:drafts,[MEDIA_SCOPE]:media,[APP_SCOPE]:drafts&&env22.NEO_CONNECT_AI_READ_APP==="1"&&env22.NEO_CONNECT_AI_APP_DRAFTS==="1"&&row.app_read_enabled===true&&row.app_drafts_enabled===true,
      "campaigns:manage":row.critical_manage_enabled===true,"campaigns:publish":row.critical_publish_enabled===true,"connect:control":row.critical_control_enabled===true};
  }
  return {`);
 replace('      } else if (p === "/environment/app-read") {','      } else if (p === "/environment/critical-oauth") {\n        result2=await criticalPolicy();\n      } else if (p === "/environment/app-read") {');
 replace('        const expiry = new Date(decodeJwt(d.token).exp * 1e3);',`        const claims=decodeJwt(d.token);
        const binding=await getConnection(d.id);
        if(hasCritical(binding?.scopes)&&(!criticalCandidate||claims.aal!=="aal1"||Array.isArray(claims.amr)&&claims.amr.some(x=>["totp","mfa/totp"].includes(x?.method))))return Response.json(false);
        const expiry = new Date(claims.exp * 1e3);`);
 replace('        if (liveConnection(row)) result2 = {','        const critical=hasCritical(row?.scopes);\n        const policy=critical?await criticalPolicy():null;\n        if (liveConnection(row)&&(!critical||(policy&&productionScopePolicy(policy).normalize(row.scopes.join(" "))===row.scopes.join(" ")))) result2 = {');
 replace('      } else if (p === "/grant/register") {\n        await sql',`      } else if (p === "/grant/register") {
        const connection=await getConnection(d.connectionId);
        if(!liveConnection(connection)||connection.client_id!==d.clientId)return Response.json(false);
        if(hasCritical(connection.scopes)){
          const gates=await criticalPolicy();
          if(!gates||productionScopePolicy(gates).normalize(connection.scopes.join(" "))!==d.scope||connection.scopes.join(" ")!==d.scope)return Response.json(false);
        }
        await sql`);
 replace('        const scopes = drafts ? row.scopes ?? [READ_SCOPE] : [READ_SCOPE];','        const critical=hasCritical(row.scopes);\n        const scopes = critical?row.scopes:drafts ? row.scopes ?? [READ_SCOPE] : [READ_SCOPE];');
 replace('        const scope = connectionScope(scopes, drafts, media, app);',`        const gates=critical?await criticalPolicy():null;
        const scope=critical?(gates?productionScopePolicy(gates).normalize(scopes.join(" ")):null):connectionScope(scopes,drafts,media,app);
        if(critical&&(!scope||scope!==scopes.join(" ")||!Array.isArray(checked.data.scopes)||checked.data.scopes.join(" ")!==scope))return Response.json(null);`);
 replace('  const enableApp=enableDrafts&&env22.NEO_CONNECT_AI_READ_APP', '  const criticalGates=profile2.name==="production"&&env22.NEO_CONNECT_AI_CRITICAL_OAUTH==="1"?await call("environment/critical-oauth",{}):null;\n  const enableApp=enableDrafts&&env22.NEO_CONNECT_AI_READ_APP');
 replace('  const verify = createNeoSession({ publishableKey: env22.NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY, request, profile: profile2 });\n  const sessions', '  const verify = createNeoSession({ publishableKey: env22.NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY, request, profile: profile2,criticalOAuth:Boolean(criticalGates) });\n  const sessions');
 replace('    enableApp,\n    confirmNeoPepSession:', '    enableApp,criticalGates,\n    confirmNeoPepSession:');
 replace('    const { ownerId, data } = await verify(token, wantsApp?',`    const critical=scope.split(" ").some(s=>["campaigns:manage","campaigns:publish","connect:control"].includes(s));
    if(critical){
      const claims=decodeJwt(token),gates=await call("environment/critical-oauth",{}).catch(()=>null);
      if(!gates||productionScopePolicy(gates).normalize(scope)!==scope||claims.aal!=="aal1"||
        Array.isArray(claims.amr)&&claims.amr.some(x=>["totp","mfa/totp"].includes(x?.method)))return null;
    }
    const { ownerId, data } = await verify(token, critical?"register_critical":wantsApp?`);
 replace('{ clientId, label: wantsApp?', '{ clientId, scopes:critical?scope.split(" "):null,label:critical?"NeoPep Connect AI - Operacoes autorizadas":wantsApp?');
 return 'import {productionScopePolicy} from "./scopes.mjs";\n'+source;
}
