import {openLocalFixture} from './local-postgres-fixture.mjs';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';

const sql = name => readFileSync(new URL('../../../release/connect-ai/central-20261201/production-app-operation.' + name + '.sql', import.meta.url), 'utf8');
const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const [owner, campaign, publication, session, request, other, secondSession] = [1, 2, 3, 4, 5, 6, 7].map(uuid);
const nativeSettings = readFileSync(new URL('../../../release/pacote-final-20261125/campaign_official_app_popup_candidate.sql', import.meta.url), 'utf8')
 .match(/create function neo_private\.campaign_app_settings_valid[\s\S]+?\$valid\$;/)[0];
const issuer = 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1';
const intent = {action:'app_publish', campaign_id:campaign, publication_id:publication, request_id:request};

const databaseFixture = `
 create role anon; create role authenticated; create role service_role;
 create schema neo_private; create schema auth;
 create function auth.jwt() returns jsonb language sql as $$ select current_setting('fixture.claims')::jsonb $$;
 create function auth.uid() returns uuid language sql as $$ select (auth.jwt()->>'sub')::uuid $$;
 create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
 insert into auth.sessions values ('${session}','${owner}',null), ('${secondSession}','${owner}',null);
 create table neo_private.connect_production_operation_previews (
 id uuid primary key default gen_random_uuid(), owner_id uuid, intent jsonb, fingerprint text, expires_at timestamptz,
 result jsonb, browser_session uuid, reviewed_browser_session uuid, armed_at timestamptz, confirmed_totp_at bigint);
 create unique index connect_production_operation_totp_once on neo_private.connect_production_operation_previews(browser_session,confirmed_totp_at)
 where confirmed_totp_at is not null;
 create table neo_private.campaign_app_groups(campaign_id uuid, owner_id uuid, deleted_at timestamptz, archived_at timestamptz);
 insert into neo_private.campaign_app_groups values ('${campaign}','${owner}',null,null);
 create table neo_private.campaign_app_publications(id uuid, campaign_id uuid, deleted_at timestamptz);
 insert into neo_private.campaign_app_publications values ('${publication}','${campaign}',null);
 create table neo_private.campaign_editor_versions(editor_id uuid, source_id uuid, owner_id uuid, channel text, revision int, draft jsonb);
 insert into neo_private.campaign_editor_versions values ('${publication}','${campaign}','${owner}','app',1,
 '{"title":"Fixture","app_settings":{"audience":"all","targets":[],"push_requested":false,"popup_enabled":true,"frequency_hours":24,"max_views":1,"priority":0,"weekdays":[0,1,2,3,4,5,6],"opens_at":"00:00","closes_at":"24:00","ends_local":""},"blocks":[{"type":"text","text":"Fixture"}]}');
 create table neo_private.campaign_dispatch_config(singleton boolean, app_enabled boolean);
 insert into neo_private.campaign_dispatch_config values(true,false);
 create function neo_private.campaign_admin_allowed() returns boolean language sql as $$ select true $$;
 ${nativeSettings}
 create function neo_private.campaign_popup_blocks(uuid,jsonb) returns jsonb language sql as $$ select $2 $$;
 create table neo_private.connect_ai_media_tickets(id uuid,owner_id uuid,state text,sha256 text,storage_version text,mime text,size_bytes bigint);
 create function neo_private.connect_ai_validate_rich_blocks(uuid,jsonb) returns void language sql as $$ select $$;

 create function neo_private.campaign_wall_time(text,text) returns timestamptz language sql as
  $$ select $1::timestamp at time zone $2 $$;
 create function public.neo_campaign_dispatch_admin_v1(text,jsonb) returns jsonb language sql as $$ select null::jsonb $$;
 create function public.neo_campaign_app_report_014(text,jsonb) returns jsonb language sql as $$ select '["test-plan"]'::jsonb $$;
 create table neo_private.native_calls(action text,payload jsonb);
 create table neo_private.native_fixture(fail boolean);
 insert into neo_private.native_fixture values(false);
 create function public.neo_campaign_central_v1(text,jsonb) returns jsonb language plpgsql as $$
 begin
  if $2->'confirmed' is distinct from 'true'::jsonb then raise exception 'fixture_must_confirm'; end if;
  insert into neo_private.native_calls values ($1,$2);
  return (select case when fail then '{}'::jsonb else jsonb_build_object('batch_id',$2->'request_id') end
   from neo_private.native_fixture);
 end;
 $$;
 `;

async function fixture(t) {
 const db = new PGlite();
 t.after(() => db.close());
 await db.exec(databaseFixture);
 await db.exec(sql('candidate'));
 const claims = async overrides => db.query("select set_config('fixture.claims',$1,false)", [JSON.stringify({
  sub:owner, iss:issuer, session_id:session, aal:'aal1', ...overrides
 })]);
 const rpc = async (phase, data) => (await db.query(
  'select public.neo_campaign_app_operation_browser_v1($1,$2) as v', [phase,data])).rows[0].v;
 async function reviewed(id) {
  await rpc('review', {id});
  await rpc('arm', {id});
  await db.exec("update neo_private.connect_production_operation_previews set armed_at=clock_timestamp()-interval '4 seconds'");
  const {ts} = (await db.query('select floor(extract(epoch from clock_timestamp()))::int as ts')).rows[0];
  await claims({aal:'aal2',amr:[{method:'totp',timestamp:ts}]});
 }
 const enable = () => db.exec(`
 update neo_private.connect_production_app_operation_gate set enabled=true, owner_id='${owner}';
 update neo_private.campaign_dispatch_config set app_enabled=true;`);
 await claims();
 return {db, claims, rpc, reviewed, enable};
}

test('candidate installs closed and permits previews only for pilot owner on Production', async t => {
 const {db, claims, rpc, enable} = await fixture(t);
 await assert.rejects(rpc('preview', intent), /unavailable/);
 await enable();
 await claims({iss:'https://qnuluspqfazdppciermw.supabase.co/auth/v1'});
 await assert.rejects(rpc('preview', intent), /unavailable/);
 await claims({sub:other});
 await assert.rejects(rpc('preview', intent), /unavailable/);
 await claims();
 assert.equal((await rpc('preview', intent)).revision, 1);
 await assert.rejects(rpc('preview', {...intent, action:'app_activate'}), /request_conflict/);
 await db.exec(sql('rollback'));
 assert.equal((await db.query('select count(*)::int as n from neo_private.connect_production_operation_previews')).rows[0].n, 1);
});
test('native scheduling uses the reviewed date, rolls back failed receipt, and confirms only once', async t => {
 const {db, claims, rpc, reviewed, enable} = await fixture(t);
 await enable();
 await db.exec(`update neo_private.campaign_editor_versions set draft=draft||jsonb_build_object('planned_local',
  to_char((now()+interval '2 days') at time zone 'America/Sao_Paulo','YYYY-MM-DD"T"HH24:MI'))`);
 await assert.rejects(rpc('preview', intent), /remove_schedule/);
 const schedule = {...intent, action:'app_schedule'};
 const preview = await rpc('preview', schedule);
 const ref = {id:preview.id};
 assert.equal((await rpc('preview', schedule)).id, preview.id);
 await assert.rejects(rpc('arm', ref), /browser_review_required/);
 await rpc('review', ref);
 await claims({session_id:secondSession});
 await assert.rejects(rpc('arm', ref), /browser_review_required/);
 await claims();
 await reviewed(preview.id);
 await db.exec('update neo_private.campaign_dispatch_config set app_enabled=false');
 await assert.rejects(rpc('confirm', ref), /native_disabled/);
 await db.exec('update neo_private.campaign_dispatch_config set app_enabled=true');
 await db.exec('update neo_private.native_fixture set fail=true');
 await assert.rejects(rpc('confirm', ref), /native_receipt_invalid/);
 assert.equal((await rpc('status', ref)).state, 'pending');
 assert.equal((await db.query('select count(*)::int as n from neo_private.native_calls')).rows[0].n, 0);
 await db.exec('update neo_private.native_fixture set fail=false');
 const receipt = await rpc('confirm', ref);
 assert.equal(receipt.state, 'registered');
 assert.deepEqual(await rpc('confirm', ref), receipt);
 assert.deepEqual(await rpc('status', ref), receipt);
 assert.deepEqual((await db.query("select action,payload->>'local_time' as scheduled from neo_private.native_calls")).rows,
  [{action:'app_schedule', scheduled:preview.planned_local}]);
});
test('changed revisions, expired approvals, unverified push, and replay are rejected', async t => {
 const {db, rpc, reviewed, enable} = await fixture(t);
 await enable();
 const preview = await rpc('preview', intent);
 await reviewed(preview.id);
 await db.exec('update neo_private.campaign_editor_versions set revision=2');
 await assert.rejects(rpc('confirm', {id:preview.id}), /preview_changed/);
 await db.exec('update neo_private.campaign_editor_versions set revision=1');
 await db.exec("update neo_private.connect_production_operation_previews set expires_at=clock_timestamp()-interval '1 minute'");
 await assert.rejects(rpc('confirm', {id:preview.id}), /expired/);
 await db.exec(`update neo_private.campaign_editor_versions set draft=jsonb_set(draft,'{app_settings,push_requested}','true')`);
 await assert.rejects(rpc('preview', {...intent, request_id:uuid(8)}), /push_unverified/);
 await db.exec(`update neo_private.campaign_editor_versions set draft=jsonb_set(draft,'{app_settings,push_requested}','false')`);
 const activation = await rpc('preview', {...intent, action:'app_activate', request_id:uuid(9)});
 await reviewed(activation.id);
 await db.exec(`insert into neo_private.connect_production_operation_previews
  (owner_id,intent,fingerprint,expires_at,browser_session,confirmed_totp_at)
  select '${owner}','{"action":"publish"}','wa',clock_timestamp(),'${session}',
   floor(extract(epoch from clock_timestamp()))`);
 await assert.rejects(rpc('confirm', {id:activation.id}), /totp_once/);
});

test('two independent PostgreSQL connections consume one App approval', {
 skip:process.env.NEO_LOCAL_POSTGRES_RACE !== '1',
 timeout:45_000
}, async t => {
 async function dockerCommand(){
  const exec = promisify(execFile);
  const env = {...process.env};
  for (const key of ['DOCKER_HOST','DOCKER_CONTEXT','DOCKER_TLS','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH']) delete env[key];
  const docker = async (...args) => (await exec('docker', ['--host=unix:///var/run/docker.sock', ...args],
   {env, timeout:20_000})).stdout.trim();
  const image = 'postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d';
  const container = await docker('run','-d','--pull=never','--rm','--network','none',
   '-e','POSTGRES_HOST_AUTH_METHOD=trust',image);
  t.after(async () => docker('stop','-t','1',container));
  await docker('exec',container,'sh','-c',
   'for i in $(seq 1 30); do pg_isready -h 127.0.0.1 -U postgres && exit 0; sleep 0.25; done; exit 1');
  return (...statements) => docker('exec',container,'psql','-XqtA','-U','postgres','-v','ON_ERROR_STOP=1',
   ...statements.flatMap(statement => ['-c',statement]));
 }
 const local=process.env.NEO_LOCAL_POSTGRES_FIXTURE_URL?await openLocalFixture('approval'):null;
 if(local)t.after(()=>local.close());
 const command=local?.command??await dockerCommand();
 const claimSpec = {sub:owner, iss:issuer, session_id:session, aal:'aal1'};
 const claim = spec => `set fixture.claims to '${JSON.stringify(spec)}';`;
 const rpc = (phase, data) => `select public.neo_campaign_app_operation_browser_v1('${phase}','${JSON.stringify(data)}');`;
 await command(databaseFixture, sql('candidate'),
  `update neo_private.connect_production_app_operation_gate set enabled=true,owner_id='${owner}';
   update neo_private.campaign_dispatch_config set app_enabled=true;`);
 const preview = JSON.parse(await command(claim(claimSpec), rpc('preview',intent)));
 const ref = {id:preview.id};
 await command(claim(claimSpec), rpc('review',ref), rpc('arm',ref),
  "update neo_private.connect_production_operation_previews set armed_at=clock_timestamp()-interval '5 seconds'");
 const ts = Number(await command('select floor(extract(epoch from clock_timestamp()))'));
 const fresh = claim({...claimSpec,aal:'aal2',amr:[{method:'totp',timestamp:ts}]});
 const output = await Promise.all([
  command(fresh,'begin','select pg_backend_pid()',rpc('confirm',ref),'select pg_sleep(1)','commit'),
  command(fresh,'begin','select pg_backend_pid()',rpc('confirm',ref),'select pg_sleep(1)','commit')
 ]);
 const [[pidA, receiptA], [pidB, receiptB]] = output.map(response => response.split('\n'));
 assert.notEqual(pidA,pidB);
 assert.deepEqual(JSON.parse(receiptA),JSON.parse(receiptB));
 assert.equal(JSON.parse(receiptA).state,'registered');
 assert.equal(await command('select count(*) from neo_private.native_calls'),'1');
 assert.equal(await command('select count(*) from neo_private.connect_production_operation_previews where confirmed_totp_at is not null'),'1');
});

test('media and native push body are independently gated and bound to the approved App snapshot',async t=>{
 const {db,rpc,enable,reviewed}=await fixture(t);
 await enable();
 const asset=uuid(70);
 await db.query(`insert into neo_private.connect_ai_media_tickets values($1,$2,'stored',repeat('a',64),'v1','image/jpeg',42)`,[asset,owner]);
 const block={id:uuid(71),type:'image',media_path:owner+'/'+asset+'.jpg',text:'Legenda'};
 await db.query("update neo_private.campaign_editor_versions set draft=jsonb_set(draft,'{blocks}',(draft->'blocks')||jsonb_build_array($1::jsonb))",[block]);
 await assert.rejects(rpc('preview',intent),/media_unverified/);
 await db.exec("update neo_private.connect_production_app_operation_gate set media_verified=true; update neo_private.campaign_editor_versions set draft=jsonb_set(draft,'{app_settings,push_requested}','true')");
 await assert.rejects(rpc('preview',intent),/push_unverified/);
 await db.exec('update neo_private.connect_production_app_operation_gate set push_verified=true');
 const preview=await rpc('preview',intent);
 assert.equal(preview.push_body,'Fixture\n\nLegenda');
 assert.deepEqual(preview.media_manifest,[{block_id:block.id,ordinal:2,mime:'image/jpeg',sha256:'a'.repeat(64),version:'v1',size:42}]);
 await reviewed(preview.id);
 await db.exec("update neo_private.connect_ai_media_tickets set storage_version='v2'");
 await assert.rejects(rpc('confirm',{id:preview.id}),/preview_changed/);
 assert.equal((await db.query('select count(*)::int as n from neo_private.native_calls')).rows[0].n,0);
});
