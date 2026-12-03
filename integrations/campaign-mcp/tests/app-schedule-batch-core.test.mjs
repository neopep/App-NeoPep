import {PGlite} from '@electric-sql/pglite';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('programação App em lote reverte a primeira ocorrência se a segunda falhar',async()=>{
 const db=new PGlite();
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const file=suffix=>readFileSync(new URL('../../../release/connect-ai/central-20261201/app-schedule-batch-core.production.'+suffix+'.sql',import.meta.url),'utf8');
 try{
  await db.exec(`
   create role anon; create role authenticated; create role service_role;
   create schema auth; create schema neo_private;
   create function auth.uid() returns uuid language sql as $$select '${id(1)}'::uuid$$;
   create function neo_private.campaign_admin_allowed() returns boolean language sql as $$select true$$;
   create table neo_private.fixture_schedule(id uuid primary key, payload jsonb);
   create function public.neo_campaign_central_v1(action text,payload jsonb)
   returns jsonb language plpgsql as $$
   begin
    if action<>'app_schedule' or payload->>'revision'<>'1' then raise exception 'revision_changed' using errcode='40001';end if;
    insert into neo_private.fixture_schedule values((payload->>'request_id')::uuid,payload) on conflict do nothing;
    return jsonb_build_object('batch_id',case when payload->>'local_time'='2026-12-10T09:01'
     then to_jsonb(gen_random_uuid()) else payload->'request_id' end);
   end $$;
  `);
  await db.exec(file('candidate'));
  const item=(n,revision)=>({publication_id:id(n),request_id:id(n+10),revision,local_time:'2026-12-10T09:00'});
  const run=async items=>(await db.query('select neo_private.connect_ai_app_schedule_batch_core($1,$2) as receipt',[id(2),items])).rows[0].receipt;
  const count=async()=> (await db.query('select count(*)::int as n from neo_private.fixture_schedule')).rows[0].n;
  await assert.rejects(run([item(3,1),item(4,2)]),{code:'40001'});
  assert.equal(await count(),0);
  await assert.rejects(run([item(3,1),{...item(4,1),local_time:'2026-12-10T09:01'}]),{code:'55000'});
  assert.equal(await count(),0);
  await assert.rejects(run([item(3,1),item(3,1)]),{code:'22023'});
  const receipt=await run([item(4,1),item(3,1)]);
  assert.deepEqual(receipt.publications.map(p=>p.publication_id),[id(3),id(4)]);
  assert.deepEqual(await run([item(4,1),item(3,1)]),receipt);
  assert.equal(await count(),2);
  const maximum=Array.from({length:30},(_,index)=>item(index+100,1));
  await assert.rejects(run([...maximum,item(130,1)]),{code:'22023'});
  await assert.rejects(run([item(100,0),item(101,1)]),{code:'22023'});
  await assert.rejects(run([item(100,2147483648),item(101,1)]),{code:'22023'});
  assert.equal(await count(),2);
  assert.equal((await run(maximum)).publications.length,30);
  assert.equal(await count(),32);
  const {rows:[grants]}=await db.query(`select has_function_privilege('authenticated',
   'neo_private.connect_ai_app_schedule_batch_core(uuid,jsonb)','execute') as allowed`);
  assert.equal(grants.allowed,false);
  await db.exec(file('rollback'));
 }finally{await db.close();}
});
