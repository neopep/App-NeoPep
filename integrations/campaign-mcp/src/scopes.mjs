// Only Teste with explicit flag may request drafts. No silent upgrade.
export const READ_SCOPE='campaigns:read';
export const DRAFT_SCOPE='campaigns:drafts';
export function allowedScope(value,enableDrafts=false){
 if(typeof value!=='string')return null;
 const parts=value.split(' ');
 if(parts.length===1&&parts[0]===READ_SCOPE)return READ_SCOPE;
 if(enableDrafts&&parts.length===2&&new Set(parts).size===2&&parts.includes(READ_SCOPE)&&parts.includes(DRAFT_SCOPE))return READ_SCOPE+' '+DRAFT_SCOPE;
 return null;
}
export function connectionScope(scopes,enableDrafts=false){
 if(!Array.isArray(scopes))return null;
 return allowedScope(scopes.join(' '),enableDrafts);
}

export const criticalScopes=Object.freeze(['campaigns:manage','campaigns:publish','connect:control']);
const editorialScopes=[DRAFT_SCOPE,'campaigns:media','campaigns:app-drafts'];
const scopeOrder=[READ_SCOPE,...editorialScopes,...criticalScopes];

// Candidate policy for the Production broker. Every grant must be registered
// explicitly and remain immutable for the lifetime of that connection.
export function productionScopePolicy(gates={}){
 const enabled=new Set([READ_SCOPE,...scopeOrder.slice(1).filter(scope=>Object.hasOwn(gates,scope)&&gates[scope]===true)]);
 const supported=scopeOrder.filter(scope=>enabled.has(scope)&&
  (!editorialScopes.slice(1).includes(scope)||enabled.has(DRAFT_SCOPE)));
 function normalize(value){
  if(typeof value!=='string')return null;
  const parts=value.split(' '),requested=new Set(parts);
  if(!requested.has(READ_SCOPE)||requested.size!==parts.length||parts.some(scope=>!supported.includes(scope))||
   (editorialScopes.slice(1).some(scope=>requested.has(scope))&&!requested.has(DRAFT_SCOPE)))return null;
  return scopeOrder.filter(scope=>requested.has(scope)).join(' ');
 }
 return Object.freeze({supported:Object.freeze(supported),normalize,
  consent:scope=>scope?.split(' ').some(value=>criticalScopes.includes(value))?'approve_critical':null});
}
