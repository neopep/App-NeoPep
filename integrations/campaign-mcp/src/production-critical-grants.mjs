// Offline candidate for the Production service adapter. Each call must read
// the current grant and gate state from the authoritative broker.
const criticalScopes = new Set(['campaigns:manage', 'campaigns:publish', 'connect:control']);
const active = (value, now) => Number.isFinite(value) && value > now;

export function createProductionCriticalGrantVerifier({readCurrentGrant, readGates, clock = Date.now}) {
 if (typeof readCurrentGrant !== 'function' || typeof readGates !== 'function' || typeof clock !== 'function') {
  throw TypeError('Authoritative grant and gate readers required');
 }
 return async (principal, alternatives) => {
  if (principal?.environment !== 'production' || principal.revoked || !principal.id || !principal.ownerId ||
   !Array.isArray(alternatives) || !alternatives.length || !alternatives.every(scope => criticalScopes.has(scope)) ||
   !Array.isArray(principal.scopes) || !principal.scopes.includes('campaigns:read')) return false;

  try {
   const [grant, gates] = await Promise.all([
    readCurrentGrant(principal.id, principal.ownerId), readGates()
   ]);
   const now = clock();
   if (grant?.id !== principal.id || grant.ownerId !== principal.ownerId || grant.environment !== 'production' ||
    grant.revokedAt || grant.campaignAdmin !== true || !active(grant.expiresAt, now) ||
    !active(grant.sessionExpiresAt, now) || !Array.isArray(grant.scopes) ||
    !grant.scopes.includes('campaigns:read')) return false;

   return alternatives.some(scope => principal.scopes.includes(scope) && grant.scopes.includes(scope) &&
    Object.hasOwn(gates ?? {}, scope) && gates[scope] === true);
  } catch {
   return false;
  }
 };
}
