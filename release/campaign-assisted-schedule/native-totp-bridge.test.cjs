const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {Client} = require(process.env.NEO_TEST_PG_DRIVER || 'pg');
const [host, port] = process.argv.slice(2);
assert.match(host || '', /^\/dev\/shm\//);
const makeClient = () => new Client({host, port: Number(port), database:'postgres',
 user:require('node:os').userInfo().username});
const sql = name => fs.readFileSync(path.join(__dirname,name),'utf8');
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
(async () => {
 const db = makeClient(), other = makeClient();
 await Promise.all([db.connect(),other.connect()]);
 try {
  await db.query(`
   create schema neo_private; create schema auth;
   create role anon; create role authenticated; create role service_role; create role neo_connect_ai_broker;
   create function auth.jwt() returns jsonb language sql as $$select current_setting('fixture.jwt')::jsonb$$;
   create function auth.uid() returns uuid language sql as $$select (auth.jwt()->>'sub')::uuid$$;
   create function neo_private.campaign_admin_allowed() returns boolean language sql as $$select true$$;
   create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
   create table neo_private.connect_production_operation_previews
    (id uuid primary key,browser_session uuid,confirmed_totp_at bigint,owner_id uuid);
   create unique index connect_production_operation_totp_once on
    neo_private.connect_production_operation_previews(browser_session,confirmed_totp_at);
   create function public.neo_campaign_operation_browser_v1(text,jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;
   create function public.neo_campaign_app_operation_browser_v1(text,jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;
  `);
  await db.query(sql('schedule-proposal.candidate.sql'));
  await db.query(sql('schedule-delegation.candidate.sql'));
  const bridge = sql('native-totp-bridge.candidate.sql');
  await assert.rejects(db.query(bridge),/schedule_totp_contract_drift/);
  await db.query('rollback');
  const hashes=(await db.query(`select md5(pg_get_functiondef(x::regprocedure)) hash
    from unnest(array['public.neo_campaign_operation_browser_v1(text,jsonb)',
     'public.neo_campaign_app_operation_browser_v1(text,jsonb)']) x`)).rows;
  await db.query(bridge.replace('025a797803a06c6f1d6dbcdb2baeffeb',hashes[0].hash)
    .replace('1f2c9a48fd7037ba47c9b0fbb5f0d337',hashes[1].hash));
  const actor=id(1), session=id(2), proposal=id(3);
  const epoch=(await db.query('select floor(extract(epoch from clock_timestamp()))::int epoch')).rows[0].epoch;
  const claims={sub:actor,session_id:session,aal:'aal2',role:'authenticated',
   iss:'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1',exp:epoch+60,amr:[{method:'totp',timestamp:epoch}]};
  const claim=(connection,value)=>connection.query("select set_config('fixture.jwt',$1,false)",[JSON.stringify(value)]);
  await Promise.all([claim(db,claims),claim(other,claims)]);
  await db.query('insert into auth.sessions values ($1,$2,null)',[session,actor]);
  await db.query(`insert into neo_private.assisted_schedule_proposal
    (id,actor,session_id,channel,selection,snapshot,reviewed_at,armed_at)
    values ($1,$2,$3,'app','{}','[]',to_timestamp($4-2),to_timestamp($4-1))`,[proposal,actor,session,epoch]);
  const consume=async connection=>(await connection.query(
   'select neo_private.campaign_consume_totp_event($1,$2,to_timestamp($3),$4) ok',
   [actor,session,epoch,proposal])).rows[0].ok;
  const native=connection=>connection.query('insert into neo_private.connect_production_operation_previews values ($1,$2,$3,$4)',
   [id(4),session,epoch,actor]);
  assert.equal(await consume(db),false);
  await db.query('update neo_private.assisted_schedule_config set enabled=true');
  await claim(db,{...claims,aal:'aal1'});
  assert.equal(await consume(db),false);
  await claim(db,claims);
  await db.query('begin');
  await native(db);
  const pending=consume(other);
  await db.query('commit');
  assert.equal(await pending,false);
  await db.query('delete from neo_private.campaign_totp_consumption_v1');
  await db.query('delete from neo_private.connect_production_operation_previews');
  await db.query('begin');
  assert.equal(await consume(db),true);
  await db.query('rollback');
  assert.equal(await consume(db),true);
  await assert.rejects(native(other),{code:'23505'});
  assert.equal(await consume(db),false);
  await db.query(sql('native-totp-bridge.disable.sql'));
  assert.equal(await consume(db),false);
  assert.equal((await db.query('select * from neo_private.campaign_totp_consumption_v1')).rowCount,1);
  console.log('Bridge: fingerprint guard, closed gate, AAL2, shared replay, rollback and retained ledger passed.');
 } finally { await Promise.all([db.end(),other.end()]); }
})().catch(error=>{console.error(error);process.exitCode=1;});
