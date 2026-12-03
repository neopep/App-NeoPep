const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {Client}=require(process.env.NEO_TEST_PG_DRIVER || 'pg');
const [host,port]=process.argv.slice(2);
assert.ok(host?.startsWith('/tmp/')||host?.startsWith('/dev/shm/'));
const connect=async()=>{const db=new Client({host,port:Number(port),database:'postgres',user:require('node:os').userInfo().username});await db.connect();return db;};
(async()=>{
 const a=await connect(),b=await connect();
 const sql=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
 try{
  await a.query(`
   create schema neo_private;create schema auth;
   create role anon;create role authenticated;create role service_role;
   create function auth.uid() returns uuid language sql as $$select current_setting('fixture.actor')::uuid$$;
   create function auth.jwt() returns jsonb language sql as $$select jsonb_build_object('session_id','00000000-0000-4000-8000-000000000001')$$;
   create function neo_private.campaign_admin_allowed() returns boolean language sql as $$select true$$;
   create table fixture_state(revision int);insert into fixture_state values(1);
   create table fixture_totp(actor uuid,session_id uuid,event_at timestamptz,proposal uuid, primary key(actor,session_id,event_at));
   create table fixture_receipts(pub text primary key,receipt uuid);
  `);
  await a.query(sql('schedule-proposal.candidate.sql'));
  await a.query(sql('campaign-ai-origin.candidate.sql'));
  const sample = '00000000-0000-4000-8000-000000000004';
  await a.query("select neo_private.record_campaign_ai_creation('app','campaign',$1)",[sample]);
  const labels=(await a.query(`select
   neo_private.campaign_admin_creation_origin('app','campaign',$1) campaign,
   neo_private.campaign_admin_creation_origin('app','publication',$1) publication,
   neo_private.campaign_admin_creation_origin('whatsapp','campaign',$1) other_channel`,[sample])).rows[0];
  assert.deepEqual(labels,{campaign:'connect_ai',publication:null,other_channel:null});
  await a.query(sql('campaign-ai-origin.rollback.sql'));
  const actor='00000000-0000-4000-8000-000000000002';
  await a.query('select set_config($1,$2,false)',['fixture.actor',actor]);
  await b.query('select set_config($1,$2,false)',['fixture.actor',actor]);
  const call=async(db,phase,data={},totp=null,channel='app')=>(await db.query(
   "select neo_private.assisted_schedule($1,$2,$4,'00000000-0000-4000-8000-000000000001',$3) result",
   [phase,data,totp,channel])).rows[0].result;
  assert.equal((await call(a,'capabilities')).enabled,false);
  await a.query(`
    create function neo_private.assisted_schedule_resolve(text,jsonb,boolean) returns jsonb language plpgsql as $$
    declare r int;
    begin
      if $3 then select revision into r from public.fixture_state for update;
      else select revision into r from public.fixture_state;end if;
      return jsonb_build_array(jsonb_build_object('publication_id','one','revision',r),
         jsonb_build_object('publication_id','two','revision',r));
    end;$$;
    create function neo_private.assisted_schedule_execute(text,jsonb,uuid) returns jsonb language plpgsql as $$
    begin
      insert into public.fixture_receipts values($2->>'publication_id',$3);
      if $2->>'publication_id'='two' and current_setting('fixture.fail',true)='yes' then
       raise exception 'fixture_failure';
      end if;
      return jsonb_build_object('batch_id',$3);
    end;$$;
  `);
  await a.query(`create function neo_private.campaign_consume_totp_event(uuid,uuid,timestamptz,uuid)
    returns boolean language sql as $$
     with consumed as (insert into public.fixture_totp values($1,$2,$3,$4)
      on conflict do nothing returning 1) select exists(select 1 from consumed)
    $$`);
  assert.equal((await call(a,'capabilities')).enabled,false);
  await assert.rejects(call(a,'preview',{scope:'global'}),/unavailable/);
  await a.query('update neo_private.assisted_schedule_config set enabled=true');
  assert.equal((await call(a,'capabilities')).enabled,true);
  const {proposal_id:id}=await call(a,'preview',{scope:'global'});
  await assert.rejects(call(a,'arm',{id}),/review_required/);
  await call(a,'review',{id});
  await b.query('select set_config($1,$2,false)',['fixture.actor','00000000-0000-4000-8000-000000000003']);
  await assert.rejects(call(b,'status',{id}),/forbidden/);
  await b.query('select set_config($1,$2,false)',['fixture.actor',actor]);
  await call(a,'arm',{id});
  await assert.rejects(call(a,'confirm',{id}),/totp_required/);
  const armed=(await a.query('select armed_at::text from neo_private.assisted_schedule_proposal where id=$1',[id])).rows[0].armed_at;
  await assert.rejects(call(a,'confirm',{id},armed),/totp_required/);
  const other=(await call(a,'preview',{scope:'global'},null,'whatsapp')).proposal_id;
  await call(a,'review',{id:other},null,'whatsapp');
  await call(a,'arm',{id:other},null,'whatsapp');
  await new Promise(resolve=>setTimeout(resolve,5));
  const event=(await a.query('select clock_timestamp()::text ts')).rows[0].ts;
  const session='00000000-0000-4000-8000-000000000001';
  await a.query('select neo_private.campaign_consume_totp_event($1,$2,$3,$4)',[actor,session,event,actor]);
  await assert.rejects(call(a,'confirm',{id},event),/totp_reused/);
  await a.query('delete from fixture_totp');
  await a.query('update fixture_state set revision=2');
  await assert.rejects(call(a,'confirm',{id},event),/revision_changed/);
  await a.query('update fixture_state set revision=1;set fixture.fail=\'yes\'');
  await assert.rejects(call(a,'confirm',{id},event),/fixture_failure/);
  assert.equal((await a.query('select * from fixture_receipts')).rowCount,0);
  await a.query("set fixture.fail='no'");
  assert.equal((await a.query('select * from fixture_totp')).rowCount,0);
  const fresh=(await a.query('select clock_timestamp()::text ts')).rows[0].ts;
  const [first,second]=await Promise.all([call(a,'confirm',{id},fresh),call(b,'confirm',{id},fresh)]);
  await assert.rejects(call(a,'confirm',{id:other},fresh,'whatsapp'),/totp_reused/);
  assert.deepEqual(first,second);
  assert.equal(first.receipts.length,2);
  assert.deepEqual(await call(b,'status',{id}),first);
  await a.query(sql('schedule-proposal.rollback.sql'));
  console.log('PostgreSQL: capability, isolamento, TOTP ausente, revisão alterada, rollback e confirmação concorrente aprovados.');
 }finally{await Promise.all([a.end(),b.end()]);}
})().catch(error=>{console.error(error);process.exitCode=1;});
