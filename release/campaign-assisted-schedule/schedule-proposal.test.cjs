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
  await a.query(sql('schedule-delegation.candidate.sql'));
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
      return (select jsonb_agg(jsonb_build_object('publication_id',id,'revision',r,
       'scheduled_at','2030-06-10T18:00:00Z','destination_ids',jsonb_build_array('00000000-0000-4000-8000-000000000008'))
       order by ordinal) from unnest(case when $2 ? 'large' then array(select n::text from generate_series(1,25) n)
        else array['one','two'] end) with ordinality as x(id,ordinal));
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
  const oversized=await call(a,'preview',{scope:'global',large:true});
  assert.equal(oversized.state,'limit_exceeded');
  assert.equal(oversized.limit,24);
  assert.equal(oversized.count,25);
  assert.deepEqual(oversized.slices.map(slice=>slice.length),[24,1]);
  assert.equal(new Set(oversized.slices.flat()).size,25);
  assert.equal((await a.query('select * from neo_private.assisted_schedule_proposal')).rowCount,0);
  await assert.rejects(call(a,'preview',{scope:'global',publication_ids:['one']}),/selection_changed/);
  const {proposal_id:id}=await call(a,'preview',{scope:'global',publication_ids:['two','one']});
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
  await a.query('truncate fixture_receipts');
  const connection='00000000-0000-4000-8000-000000000005';
  const otherConnection='00000000-0000-4000-8000-000000000006';
  const policy={
   expires_at:new Date(Date.now()+60_000).toISOString(),max_publications:2,channels:['app'],
   destination_ids:['00000000-0000-4000-8000-000000000008'],
   schedule_from:'2030-01-01T00:00:00Z',schedule_until:'2031-01-01T00:00:00Z'
  };
  const control=async(db,phase,proposalId,data={},conn=connection)=>(await db.query(
   'select neo_private.schedule_delegation_control($1,$2,$3,$4) result',
   [phase,conn,proposalId,data])).rows[0].result;
  await assert.rejects(control(a,'grant',null,policy),/delegation_unavailable/);
  await a.query(`
   create function neo_private.verify_schedule_delegation_proof(uuid,uuid,uuid,text,jsonb)
   returns boolean language sql as $$select current_setting('fixture.proof',true)=$4$$;
   update neo_private.schedule_delegation_gate set enabled=true
  `);
  await assert.rejects(control(a,'grant',null,{...policy,confirmed:true}),/proof_required/);
  await a.query("set fixture.proof='grant'");
  const grant=async(overrides={})=>(await control(a,'grant',null,{...policy,...overrides})).delegation_id;
  const good=await grant();
  const revoked=await grant();
  const expired=await grant();
  const quota=await grant({max_publications:1});
  const destination=await grant({destination_ids:[otherConnection]});
  const hours=await grant({schedule_until:'2030-02-01T00:00:00Z'});
  const prepare=async(delegationId)=>{
   const {proposal_id:id}=await call(a,'preview',{scope:'global'});
   await a.query("set fixture.proof='review'");
   await control(a,'review',id,{delegation_id:delegationId});
   return id;
  };
  for(const limited of [quota,destination,hours]){
   const id=await prepare(limited);
   await a.query("set fixture.proof='confirm'");
   await assert.rejects(control(a,'confirm',id,{delegation_id:limited}),/delegation_forbidden/);
  }
  const revokedProposal=await prepare(revoked);
  const expiredProposal=await prepare(expired);
  await control(a,'revoke',revoked);
  await a.query("update neo_private.schedule_delegation set expires_at=clock_timestamp() where id=$1",[expired]);
  await a.query("set fixture.proof='confirm'");
  await assert.rejects(control(a,'confirm',revokedProposal,{delegation_id:revoked}),/delegation_forbidden/);
  await assert.rejects(control(a,'confirm',expiredProposal,{delegation_id:expired}),/delegation_forbidden/);

  const delegatedProposal=await prepare(good);
  const data={delegation_id:good,confirmed:true};
  await assert.rejects(control(a,'confirm',delegatedProposal,data),/delegation_forbidden/);
  await a.query("set fixture.proof='confirm'");
  await assert.rejects(control(a,'confirm',delegatedProposal,data,otherConnection),/delegation_forbidden/);
  await a.query('update fixture_state set revision=2');
  await assert.rejects(control(a,'confirm',delegatedProposal,data),/revision_changed/);
  await a.query("update fixture_state set revision=1;set fixture.fail='yes'");
  await assert.rejects(control(a,'confirm',delegatedProposal,data),/fixture_failure/);
  assert.equal((await control(a,'list',null)).find(row=>row.id===good).remaining,2);
  assert.equal((await a.query('select * from fixture_receipts')).rowCount,0);
  await a.query("set fixture.fail='no'");
  await b.query("set fixture.proof='confirm'");
  const results=await Promise.all([control(a,'confirm',delegatedProposal,data),control(b,'confirm',delegatedProposal,data)]);
  assert.deepEqual(results[0],results[1]);
  assert.equal(results[0].receipts.length,2);
  assert.equal((await control(a,'list',null)).find(row=>row.id===good).remaining,0);
  await a.query("set fixture.proof='status'");
  assert.deepEqual(await control(a,'status',delegatedProposal,data),results[0]);
  for (const role of ['anon','authenticated','service_role']) {
   const permissions=(await a.query(`select
    has_table_privilege($1,'neo_private.schedule_delegation','select') as readable,
    has_function_privilege($1,'neo_private.schedule_delegation_control(text,uuid,uuid,jsonb)','execute') as executable`,[role])).rows[0];
   assert.deepEqual(permissions,{readable:false,executable:false});
  }
  await a.query(sql('schedule-delegation.rollback.sql'));
  await a.query(sql('schedule-proposal.rollback.sql'));
  console.log('PostgreSQL: delegação, escopo, prova sintética, expiração, revogação, cotas, corrida, recibos e reversão aprovados.');
  console.log('PostgreSQL: capability, isolamento, TOTP ausente, revisão alterada, rollback e confirmação concorrente aprovados.');
 }finally{await Promise.all([a.end(),b.end()]);}
})().catch(error=>{console.error(error);process.exitCode=1;});
