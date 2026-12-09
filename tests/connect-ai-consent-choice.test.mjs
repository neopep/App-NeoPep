import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
const src=readFileSync(new URL('../dist/admin/admin-connect-ai.js',import.meta.url),'utf8');
test('consent script parses',()=>{new Script(src)});
test('explicit new connection choice gates approval',()=>{
 assert.match(src,/connectionChoiceRequired=true;approve.disabled=true/);
 assert.match(src,/reuseSelect.disabled=true/);
 assert.match(src,/create.value=newConnectionChoice/);
 assert.match(src,/approve.disabled=!creating/);
 assert.match(src,/connectionChoiceRequired&&reuseSelect\?\.value!==newConnectionChoice/);
});
test('reuse excludes revoked, expired and mismatched connections',()=>{
 assert.match(src,/r.client_id===params.get\('client_id'\)&&r.scopes\?\.join\(' '\)===scope/);
 assert.match(src,/!r.revoked_at&&Date.parse\(r.expires_at\)>Date.now\(\)/);
 assert.match(src,/priority\(b\)-priority\(a\)/);
 assert.match(src,/ela não pode ser reutilizada/);
});
test('failed lookup stays blocked and new connection does not inherit authorization',()=>{
 assert.match(src,/Não foi possível consultar conexões existentes. Reinicie a autorização antes de criar outra/);
 assert.match(src,/Nova conexão selecionada. Autorizações anteriores não serão transferidas/);
});
