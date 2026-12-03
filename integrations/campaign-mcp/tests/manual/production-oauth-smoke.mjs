// Read-only check against the published MCP endpoint. No credentials are accepted.
import assert from 'node:assert/strict';

const origin = 'https://connect.neopep.com.br';
const resource = origin + '/mcp';
const resourceMetadata = origin + '/.well-known/oauth-protected-resource/mcp';

async function request(url, options) {
 return fetch(url, {redirect:'error', signal:AbortSignal.timeout(10_000), ...options});
}

const discoveryResponses = await Promise.all([
 request(resourceMetadata),
 request(origin + '/.well-known/oauth-authorization-server')
]);
for (const response of discoveryResponses) assert.equal(response.status, 200);
const [resourceDocument, issuer] = await Promise.all(discoveryResponses.map(response => response.json()));
assert.equal(resourceDocument.resource, resource);
assert.deepEqual(resourceDocument.authorization_servers, [origin]);
assert.equal(issuer.issuer, origin);
assert.equal(issuer.token_endpoint, origin + '/oauth/token');
assert.ok(issuer.grant_types_supported.includes('refresh_token'));
assert.ok(issuer.code_challenge_methods_supported.includes('S256'));
assert.deepEqual(new Set(resourceDocument.scopes_supported), new Set(issuer.scopes_supported));
assert.ok(resourceDocument.scopes_supported.includes('campaigns:read'));

const response = await request(resource, {
 method:'POST',
 headers:{'Content-Type':'application/json'},
 body:JSON.stringify({
  jsonrpc:'2.0', id:1, method:'initialize',
  params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'neopep-smoke',version:'1'}}
 })
});
assert.equal(response.status, 401);
assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/);
assert.ok(response.headers.get('www-authenticate')?.includes(`resource_metadata="${resourceMetadata}"`));
console.log('OK: descoberta OAuth, PKCE S256, anúncio de refresh e recusa de MCP sem sessão em Produção.');
