import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openSessionBroker} from '../src/session-broker.mjs';
import {testProfile} from '../src/environments.mjs';

test('contabiliza statements do broker público sem registrar parâmetros ou respostas',async()=>{
 let count=0,revoked=false;
 const sql=async(strings)=>{
  count++;
  const statement=strings.join('?');
  if(statement.includes('select project_ref'))return [{project_ref:testProfile.project}];
  if(statement.includes('select id,owner_id'))return [{id:'fixture',owner_id:'fixture',client_id:'fixture',
   expires_at:new Date(Date.now()+60000),revoked_at:revoked?new Date():null}];
  if(statement.includes('select s.iv'))return [];
  throw Error('unexpected statement type');
 };
 sql.end=async()=>{};
 const broker=await openSessionBroker({NEO_CONNECT_AI_SESSION_KEY:'11'.repeat(32),
  NEO_CONNECT_AI_DB:{connectionString:'fixture'},NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY:'fixture'},
 async()=>{throw Error('unexpected network request');},()=>sql,testProfile);
 const call=path=>broker.fetch(new Request('https://fixture.invalid'+path,{
  method:'POST',body:JSON.stringify({id:'fixture',ownerId:'fixture'})
 }));
 const start=performance.now();
 try{
  await broker.verifyDatabase();
  assert.ok(await (await call('/connection/read')).json());
  assert.equal(await (await call('/session/read')).json(),null);
  assert.equal(count,3);
  if(process.env.NEO_POLL_COMPARISON==='1')console.log(JSON.stringify({
   operation:'mcp_list_broker_path',transport:'hyperdrive_client',statements:count,durationMs:performance.now()-start
  }));
  revoked=true;
  assert.equal(await (await call('/connection/read')).json(),null);
  assert.equal(count,4);
 }finally{await broker.close();}
});
