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
  const call=async(db,phase,data={},totp=null)=>(await db.query(
   "select neo_private.assisted_schedule($1,$2,'app','00000000-0000-4000-8000-000000000001',$3) result",
   [phase,data,totp])).rows[0].result;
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
  const {proposal_id:id}=await call(a,'preview',{scope:'global'});
  await b.query('select set_config($1,$2,false)',['fixture.actor','00000000-0000-4000-8000-000000000003']);
  await assert.rejects(call(b,'status',{id}),/forbidden/);
  await b.query('select set_config($1,$2,false)',['fixture.actor',actor]);
  await call(a,'arm',{id});
  await assert.rejects(call(a,'confirm',{id}),/totp_required/);
  await a.query('update fixture_state set revision=2');
  await assert.rejects(call(a,'confirm',{id},new Date()),/revision_changed/);
  await a.query('update fixture_state set revision=1;set fixture.fail=\'yes\'');
  await assert.rejects(call(a,'confirm',{id},new Date()),/fixture_failure/);
  assert.equal((await a.query('select * from fixture_receipts')).rowCount,0);
  await a.query("set fixture.fail='no'");
  const [first,second]=await Promise.all([call(a,'confirm',{id},new Date()),call(b,'confirm',{id},new Date())]);
  assert.deepEqual(first,second);
  assert.equal(first.receipts.length,2);
  assert.deepEqual(await call(b,'status',{id}),first);
  await a.query(sql('schedule-proposal.rollback.sql'));
  console.log('PostgreSQL: capability, isolamento, TOTP ausente, revisão alterada, rollback e confirmação concorrente aprovados.');
 }finally{await Promise.all([a.end(),b.end()]);}
})().catch(error=>{console.error(error);process.exitCode=1;});
