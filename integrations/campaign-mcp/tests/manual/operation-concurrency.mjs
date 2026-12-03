// Run only against an empty, disposable local PostgreSQL cluster.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {readFileSync,readdirSync} from 'node:fs';
import postgres from 'postgres';

const url=new URL(process.env.NEO_DISPOSABLE_PG_URL||'postgres://localhost/invalid');
if(!['postgres:','postgresql:'].includes(url.protocol)||
 !['localhost','127.0.0.1','[::1]'].includes(url.hostname)||
 !/^\/neo_operation_fixture_[a-z0-9_]+$/.test(url.pathname)||url.search||url.hash)
 throw Error('Use uma base local descartável neo_operation_fixture_* e uma URL sem opções.');
const a=postgres(url.toString(),{max:1,prepare:false,connect_timeout:5});
const b=postgres(url.toString(),{max:1,prepare:false,connect_timeout:5});
const root=new URL('../../../../',import.meta.url);
const file=path=>readFileSync(new URL(path,root),'utf8');
const apply=path=>a.unsafe(file(path));
const actor='00000000-0000-0000-0000-000000000001';
const session=randomUUID();
const issuer='https://qnuluspqfazdppciermw.supabase.co/auth/v1';
const armToken={iss:issuer,session_id:session,aal:'aal1'};
const confirmToken={...armToken,aal:'aal2',amr:[{method:'totp',timestamp:Math.floor(Date.now()/1000)-10}]};
const asActor=async (cx,token,fn)=>cx.begin(async tx=>{
 await tx`select set_config('request.jwt.claim.sub',${actor},true),set_config('request.jwt.claims',${JSON.stringify(token)},true)`;
 return fn(tx);
});
const central=async (tx,action,data)=>(await tx`select public.neo_campaign_central_v1(${action},${tx.json(data)}) as result`)[0].result;
const operation=async (tx,phase,data)=>(await tx`select public.neo_campaign_operation_browser_v1(${phase},${tx.json(data)}) as result`)[0].result;
const counts=async ()=>(await a`select (select count(*)::int from neo_private.connect_campaign_operation_confirmations) as approvals,
 (select count(*)::int from neo_private.campaign_wa_rich_batches) as batches`)[0];
try{
 const [state]=await a`select current_database() as db,to_regnamespace('neo_private') is null and to_regnamespace('auth') is null as fresh,pg_backend_pid() as pid`;
 const [{pid}]=await b`select pg_backend_pid() as pid`;
 assert.equal('/'+state.db,url.pathname);
 assert.equal(state.fresh,true,'O banco deve estar vazio');
 assert.notEqual(state.pid,pid);
 const fixture=file('tests/shop.test.cjs').match(/db\.exec\(`(create role service_role;[^\x60]+)`\)/)[1];
 await a.unsafe(fixture+`create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;`);
 for(const migration of readdirSync(new URL('supabase/migrations/',root)).sort())await apply('supabase/migrations/'+migration);
 await apply('tests/fixtures/connect/whatsapp-grupos.sql');
 for(const migration of ['campaign-editor/20261124233000_campaign_editor_versions.sql',
  'campaign-dispatch/20261124234500_campaign_dispatch.sql',
  'campaign-wa-homologation/20261125023000_campaign_wa_homologation.sql',
  ...readdirSync(new URL('release/campaign-rich/',root)).filter(name=>name.endsWith('.sql')).sort().map(name=>'campaign-rich/'+name)])
  await apply('release/'+migration);
 await apply('tests/campaign-central-seed.sql');
 await apply('release/campaign-central/20261125143000_campaign_central.sql');
 for(const migration of ['20261125210000_campaign_delete.sql','20261125211000_campaign_weekly.sql','auditoria-final-preflight.sql',
  '20261125222000_campaign_publication_delete.sql','20261125223000_campaign_recurrence_times.sql','20261125224000_campaign_manual_delete.sql',
  'auditoria-final-postflight.sql'])await apply('release/pacote-final-20261125/'+migration);
 await apply('tests/campaign-central.sql');
 await apply('tests/fixtures/connect/operation-edit-scheduled.sql');
 await apply('release/connect-ai/central-20261201/operation-confirmation.candidate.sql');
 await apply('release/connect-ai/central-20261201/operation-native.teste.candidate.sql');
 const fixtureSql=file('tests/campaign-operation-browser.sql');
 await a.unsafe(fixtureSql.slice(0,fixtureSql.indexOf('do $$')));
 await a`insert into auth.sessions(id,user_id) values(${session},${actor})`;
 await a`update neo_private.connect_campaign_operation_gate set enabled=true,owner_id=${actor}`;
 const {base,preview}=await asActor(a,armToken,async tx=>{
  const parent=await central(tx,'create',{title:'Fixture concorrente',request_id:randomUUID()});
  const [{wall}]=await tx`select to_char((now()+interval '2 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI') as wall`;
  const draft={title:'Fixture concorrente',blocks:[{type:'text',text:'Fixture'}],
   groups:['00000000-0000-0000-0000-000000000011:1@g.us'],timezone:'America/Sao_Paulo',audience:'all',planned_local:wall};
  const ids=[randomUUID(),randomUUID()];
  for(const publication_id of ids)await central(tx,'save',{...parent,publication_id,request_id:randomUUID(),revision:0,draft});
  const preview=await operation(tx,'preview',{...parent,action:'schedule_batch',publication_ids:ids});
  await operation(tx,'arm',{id:preview.id});
  await tx`update neo_private.connect_campaign_operation_previews set armed_at=clock_timestamp()-interval '30 seconds' where id=${preview.id}`;
  return {base:parent,preview};
 });
 const before=await counts();
 await assert.rejects(asActor(a,confirmToken,async tx=>{
  await operation(tx,'confirm',{id:preview.id});
  throw Error('reverter fixture');
 }),/reverter fixture/);
 assert.deepEqual(await counts(),before);
 const confirm=cx=>asActor(cx,confirmToken,tx=>operation(tx,'confirm',{id:preview.id}));
 const [first,second]=await Promise.all([confirm(a),confirm(b)]);
 assert.deepEqual(first,second);
 assert.deepEqual(await counts(),{approvals:before.approvals+1,batches:before.batches+2});

 const item=first.publications[0];
 const replacement=await asActor(a,armToken,async tx=>{
  const review=await operation(tx,'preview',{...base,action:'replace_schedule',publication_id:item.publication_id,batch_id:item.batch_id,
   new_local:new Date(Date.now()+4*86400000).toISOString().slice(0,16)});
  await operation(tx,'arm',{id:review.id});
  await tx`update neo_private.connect_campaign_operation_previews set armed_at=clock_timestamp()-interval '30 seconds' where id=${review.id}`;
  return review;
 });
 let locked,started;
 const acquired=new Promise(resolve=>{locked=resolve;});
 const cancelling=new Promise(resolve=>{started=resolve;});
 const claim=b.begin(async tx=>{
  // Model the executor's committed claim state under the same message row lock.
  await tx`update neo_private.campaign_wa_rich_messages set state='leased',attempts=1 where batch_id=${item.batch_id}`;
  locked();await cancelling;
  for(let attempt=0;attempt<100;attempt++){
   await tx`select pg_stat_clear_snapshot()`;
   const [activity]=await tx`select wait_event_type from pg_stat_activity where pid=${state.pid}`;
   if(activity?.wait_event_type==='Lock')return;
   await delay(20);
  }
  throw Error('O substituição não chegou a disputar a trava da mensagem');
 });
 await Promise.race([acquired,claim]);
 const cancelToken={...confirmToken,amr:[{method:'totp',timestamp:confirmToken.amr[0].timestamp+1}]};
 const denied=assert.rejects(asActor(a,cancelToken,tx=>operation(tx,'confirm',{id:replacement.id})),{code:'55000'});
 started();
 await Promise.all([claim,denied]);
 assert.equal((await counts()).approvals,before.approvals+1);
 await apply('tests/campaign-operation-rich-media.sql');
 assert.equal((await counts()).batches,before.batches+2,'A homologação de mídia deve reverter seus lotes');
 console.log('OK: foto, legenda, grupo e data na fila nativa, recibo recuperado e rollback.');
 console.log('OK: dois backends, rollback, consumo único e substituição após claim pendente.');
}finally{await Promise.allSettled([a.end({timeout:2}),b.end({timeout:2})]);}
