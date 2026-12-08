const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const src=fs.readFileSync('src/cloud.js','utf8'),ui=fs.readFileSync('dist/admin/admin-connect-ai.js','utf8'),bio=fs.readFileSync('dist/admin/biometric-pilot.mjs','utf8');
test('reuse adapter has independent biometric purpose, exact request hash, same browser session, fixed origin and no fallback',()=>{
 const s=src.match(/^ async prepareConnectAIOAuthReuse\([\s\S]*?(?=^ get connectAIDedicatedAvailable)/m)?.[0];assert.ok(s);
 for(const t of ["neo_connect_ai_oauth_reuse_v1","'oauth_connection_reuse'","p_phase:'arm'","sameSession(fresh)","'X-Neo-Session-Mode':'reuse'","'https://connect.neopep.com.br'","validateConnectAIReturn(target,redirect)","if(used||!live())"])assert.ok(s.includes(t),t);
 assert.doesNotMatch(s,/signInWithPassword|register_critical|approveConnectAI\(/);
 assert.match(bio,/['"]oauth_connection_reuse['"]/);
 assert.match(ui,/current\.searchParams\.get\('connectAiReuse'\)==='1'/);
 assert.match(ui,/r\.client_id===params\.get\('client_id'\)&&r\.scopes\?\.join\(' '\)===scope/);
 assert.match(ui,/reuseController\?\.cancel\(\)/);
});
