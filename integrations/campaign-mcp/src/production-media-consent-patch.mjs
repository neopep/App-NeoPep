// Exact anchors for candidate v20; never apply to an arbitrary bundle.
// Enables only canonical, explicitly approved media scope, behind existing gates.
export function patchMediaConsent(source) {
 const once=(a,b)=>{if(source.split(a).length!==2)throw Error('unexpected anchor: '+a.slice(0,90));source=source.replace(a,b)};
 once('var DRAFT_SCOPE = "campaigns:drafts";','var DRAFT_SCOPE = "campaigns:drafts";\nvar MEDIA_SCOPE = "campaigns:media";');
 once('function allowedScope(value, enableDrafts = false) {','function allowedScope(value, enableDrafts = false, enableMedia = false) {');
 once('  return null;\n}\n__name(allowedScope, "allowedScope");','  if (enableDrafts && enableMedia && parts.length === 3 && new Set(parts).size === 3 && [READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE].every(s=>parts.includes(s))) return [READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE].join(" ");\n  return null;\n}\n__name(allowedScope, "allowedScope");');
 once('function connectionScope(scopes, enableDrafts = false) {','function connectionScope(scopes, enableDrafts = false, enableMedia = false) {');
 once('return allowedScope(scopes.join(" "), enableDrafts);','return allowedScope(scopes.join(" "), enableDrafts, enableMedia);');
 once('confirmNeoPepSession, enableDrafts = false }) {','confirmNeoPepSession, enableDrafts = false, enableMedia = false }) {');
 once('  const scopesSupported = drafts ? [READ_SCOPE, DRAFT_SCOPE] : [READ_SCOPE];','  const media = drafts && enableMedia === true;\n  const scopesSupported = media ? [READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE] : drafts ? [READ_SCOPE,DRAFT_SCOPE] : [READ_SCOPE];');
 once('allowedScope(requestedScope, drafts) ||','allowedScope(requestedScope, drafts, media) ||');
 once('connectionScope(identity.scopes ?? [READ_SCOPE], drafts) !== allowedScope(requestedScope, drafts)','connectionScope(identity.scopes ?? [READ_SCOPE], drafts, media) !== allowedScope(requestedScope, drafts, media)');
 const a='allowedScope(fields.scope, drafts)';
 if(source.split(a).length!==3)throw Error('exchange scope anchors');
 source=source.replaceAll(a,'allowedScope(fields.scope, drafts, media)');
 once('connectionScope(grant.scopes ?? [READ_SCOPE], drafts)','connectionScope(grant.scopes ?? [READ_SCOPE], drafts, media)');
 once('  const drafts = new URL(resource).origin === "https://connect.neopep.com.br" && issuer.metadata?.scopes_supported?.includes(DRAFT_SCOPE);','  const drafts = new URL(resource).origin === "https://connect.neopep.com.br" && issuer.metadata?.scopes_supported?.includes(DRAFT_SCOPE);\n  const media = drafts && issuer.metadata?.scopes_supported?.includes(MEDIA_SCOPE);');
 const b='allowedScope(p.scope, drafts)';
 if(source.split(b).length!==3)throw Error('consent scope anchors');
 source=source.replaceAll(b,'allowedScope(p.scope, drafts, media)');
 once('(p.scope.includes(DRAFT_SCOPE) ? "approve_drafts" : "approve")','(p.scope.split(" ").includes(MEDIA_SCOPE) ? "approve_media" : p.scope.includes(DRAFT_SCOPE) ? "approve_drafts" : "approve")');
 once('!["list", "register", "register_drafts", "inspect", "revoke"].includes(action) || action === "register_drafts" && profile2.name !== "production"','!["list", "register", "register_drafts", "register_media", "inspect", "revoke"].includes(action) || ["register_drafts","register_media"].includes(action) && profile2.name !== "production"');
 once('        const scope = connectionScope(scopes, drafts);','        const media = drafts && (await (await createProductionMediaBrokerGate({profile:profile2,env:env22,sql,getConnection,readSession,verify})("/environment/media",{})).json()) === true;\n        const scope = connectionScope(scopes, drafts, media);');
 once('  const enableDrafts = wantsDrafts && await call("environment/drafts", {}) === true;','  const enableDrafts = wantsDrafts && await call("environment/drafts", {}) === true;\n  const enableMedia = enableDrafts && env22.NEO_CONNECT_AI_MEDIA === "1" && await call("environment/media", {}).catch(()=>false) === true;');
 once('    enableDrafts,\n    confirmNeoPepSession:', '    enableDrafts,\n    enableMedia,\n    confirmNeoPepSession:');
 once('    const wantsDrafts = scope === READ_SCOPE + " " + DRAFT_SCOPE;\n    if (wantsDrafts && !enableDrafts) return null;','    const wantsMedia = scope === [READ_SCOPE,DRAFT_SCOPE,MEDIA_SCOPE].join(" ");\n    const wantsDrafts = wantsMedia || scope === READ_SCOPE + " " + DRAFT_SCOPE;\n    if ((wantsMedia && (!enableMedia || await call("environment/media",{}).catch(()=>false)!==true)) || (wantsDrafts && !enableDrafts)) return null;');
 once('wantsDrafts ? "register_drafts" : "register", { clientId, label: wantsDrafts ? "NeoPep Connect AI \\u2013 Rascunhos Produção" : "NeoPep Connect AI" }','wantsMedia ? "register_media" : wantsDrafts ? "register_drafts" : "register", { clientId, label: wantsMedia ? "NeoPep Connect AI - Midias Producao" : wantsDrafts ? "NeoPep Connect AI \\u2013 Rascunhos Produção" : "NeoPep Connect AI" }');
 return source;
}
