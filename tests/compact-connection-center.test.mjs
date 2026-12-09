import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../dist/admin/admin-connect-ai.js',import.meta.url),'utf8');
const window={location:{origin:'https://app.neopep.com.br'}};runInNewContext(source.replace('return {mount};','return {mount,prioritizeConnectionCards};'),{window});
const sort=window.NeoAdminConnectAI.prioritizeConnectionCards;
test('presentation prioritizes eligible publishing, then preserved grants, then ticket counts; no input mutation',()=>{
 const rows=[{id:'read',created_at:'2026-12-09'},{id:'old',created_at:'2026-12-01'},{id:'grant',created_at:'2026-12-02'},{id:'tickets',created_at:'2026-12-03'},{id:'eligible',created_at:'2026-12-04'}];
 const data=new Map([['grant',{stored_autonomous_grants:1}],['tickets',{pending_stored_tickets:2}]]);
 assert.deepEqual(Array.from(sort(rows,r=>r.id==='eligible',data),r=>r.id),['eligible','grant','tickets','read','old']);
 assert.deepEqual(rows.map(r=>r.id),['read','old','grant','tickets','eligible']);
});
test('compact cards retain explicit filters, full identity and selection; no cleanup mutation',()=>{
 assert.match(source,/identity\(row,true\)/);
 assert.match(source,/Outras conexões OAuth vigentes/);
 assert.match(source,/filter\.value==='active'&&!q/);
 assert.match(source,/Gerenciar conexão/);
 assert.equal((source.match(/connectAIConnections\('revoke',revokeId\)/g)||[]).length,1);
});
