import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {buildProductionOperationSql} from '../../../release/connect-ai/central-20261201/production-operation-build.mjs';

const release = name => readFileSync(new URL('../../../release/connect-ai/central-20261201/' + name, import.meta.url), 'utf8');
const [owner, campaign, publication, session, other] = [1, 2, 3, 4, 5].map(n => '00000000-0000-0000-0000-00000000000' + n);
const issuer = 'https://cpslafpzjtbpmoxxysaa.supabase.co/auth/v1';

async function fixture(db) {
 await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema neo_private;
  create function auth.jwt() returns jsonb language sql stable as
   $$ select current_setting('fixture.claims')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
  create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
  insert into auth.sessions values ('${session}', '${owner}', null);
  create function neo_private.campaign_admin_allowed() returns boolean language sql as $$ select true $$;
  create table neo_private.campaign_wa_rich_batches(id uuid);
  create table neo_private.campaign_wa_rich_messages(id uuid);
  create table neo_private.campaign_weekly_occurrences(id uuid);
  create table neo_private.connect_wa_selected_groups(id uuid);
  create function public.neo_campaign_weekly_v1(text,jsonb) returns jsonb language sql as $$ select null::jsonb $$;
  create function public.neo_campaign_wa_sync(text,uuid,jsonb) returns jsonb language sql as
   $$ select '[{"id":"synthetic-group","name":"Synthetic group","state":"eligible"}]'::jsonb $$;
  create table neo_private.fixture_native(revision integer, calls integer, fail boolean);
  insert into neo_private.fixture_native values (1, 0, false);
  create function public.neo_campaign_central_v1(p_action text,p_data jsonb) returns jsonb
  language plpgsql as $$
  begin
   if p_action='get' then return jsonb_build_object('campaign_id', p_data->'campaign_id'); end if;
   if p_action='load' then
    perform 1 from neo_private.fixture_native for update;
    return (select jsonb_build_object('channel','whatsapp','revision',revision,
     'editor_id','${publication}','draft','{"groups":["synthetic-group"],"blocks":[{"type":"text","text":"Fixture"}]}'::jsonb)
     from neo_private.fixture_native);
   end if;
   if p_action='publish' then
    if p_data->'confirmed' is distinct from 'true'::jsonb then raise exception 'unconfirmed fixture'; end if;
    update neo_private.fixture_native set calls=calls+1;
    return (select case when fail then '{}'::jsonb else jsonb_build_object('batch_id',p_data->'request_id') end
     from neo_private.fixture_native);
   end if;
   raise exception 'unexpected native fixture action';
  end $$;
 `);
 await db.exec(release('operation-confirmation.candidate.sql'));
}

function calls(db) {
 return (async (phase, data) => (await db.query(
  'select public.neo_campaign_operation_browser_v1($1,$2) as value', [phase, data]
 )).rows[0].value);
}

const intent = {action: 'publish', campaign_id: campaign, publication_id: publication};

test('generated SQL is pinned to Teste source and installs with its gate closed', async () => {
 assert.throws(() => buildProductionOperationSql('changed'), /Teste operation SQL changed/);
 const sql = buildProductionOperationSql();
 assert.doesNotMatch(sql, /qnuluspqfazdppciermw|'test'|"test"/);
 const db = new PGlite();
 try {
  await fixture(db);
  await db.exec('drop function public.neo_campaign_weekly_v1(text,jsonb)');
  await assert.rejects(db.exec(sql), /production_operation_dependencies_missing/);
  await db.exec("rollback; create function public.neo_campaign_weekly_v1(text,jsonb) returns jsonb language sql as $$ select null::jsonb $$;");
  await db.exec(sql);
  await db.exec(`select set_config('fixture.claims','{"sub":"${owner}","iss":"${issuer}"}',false)`);
  await db.exec('set role authenticated');
  await assert.rejects(calls(db)('preview', intent), /campaign_operation_unavailable/);
  await assert.rejects(db.exec('select * from neo_private.connect_production_operation_previews'), {code: '42501'});
  await db.exec('set role anon');
  await assert.rejects(calls(db)('preview', intent), {code: '42501'});
  await db.exec('reset role');
  await assert.rejects(db.exec(sql), /production_operation_browser_already_present/);
  await db.exec('rollback');
  await db.exec(release('production-operation-rollback.sql'));
  await assert.rejects(calls(db)('preview', intent), {code: '42883'});
 } finally {
  await db.close();
 }
});

test('synthetic handoff binds TOTP, issuer, owner and revision and rolls back failed native writes', async () => {
 const db = new PGlite();
 try {
  await fixture(db);
  // Bypass the gate predicate only in the in-memory fixture. The generated gate stays false.
  const sql = buildProductionOperationSql().replace('g.singleton and g.enabled and g.owner_id=actor',
   'g.singleton and g.owner_id=actor');
  await db.exec(sql);
  await db.query('update neo_private.connect_production_operation_gate set owner_id=$1', [owner]);
  const run = calls(db);
  const claims = async (overrides = {}) => db.query("select set_config('fixture.claims',$1,false)", [JSON.stringify({
   sub: owner, iss: issuer, ...overrides
  })]);
  const setFixture = sql => db.exec('reset role; ' + sql + '; set role authenticated');
  await db.exec('set role authenticated');
  await claims({iss: 'https://invalid.example/auth/v1'});
  await assert.rejects(run('preview', intent), /campaign_operation_unavailable/);
  await claims();
  const {id} = await run('preview', intent);
  const key = {id};
  assert.deepEqual(await run('status', key), {state: 'pending'});
  await assert.rejects(run('arm', key), /campaign_operation_browser_session_required/);
  await claims({sub: other, session_id: session});
  await assert.rejects(run('status', key), /campaign_operation_unavailable/);
  await claims({session_id: session});
  await assert.rejects(run('arm', key), /production_operation_browser_review_required/);
  await run('review', key);
  await run('arm', key);
  await assert.rejects(run('confirm', key), /campaign_operation_totp_required/);
  await setFixture("update neo_private.connect_production_operation_previews set armed_at=clock_timestamp()-interval '10 seconds'");
  const totp = {session_id: session, aal: 'aal2', amr: [{method: 'totp', timestamp: Math.floor(Date.now() / 1000)}]};
  await claims(totp);
  await setFixture("update auth.sessions set not_after=clock_timestamp()-interval '1 second'");
  await assert.rejects(run('confirm', key), /campaign_operation_browser_session_required/);
  await setFixture('update auth.sessions set not_after=null; update neo_private.fixture_native set revision=2');
  await assert.rejects(run('confirm', key), /campaign_operation_preview_changed/);
  await setFixture('update neo_private.fixture_native set revision=1,fail=true');
  await assert.rejects(run('confirm', key), /campaign_operation_result_unavailable/);
  assert.deepEqual(await run('status', key), {state: 'pending'});
  await setFixture('update neo_private.fixture_native set fail=false');
  const receipt = {state: 'registered', batch_id: id};
  assert.deepEqual(await run('confirm', key), receipt);
  assert.deepEqual(await run('confirm', key), receipt);
  assert.deepEqual(await run('status', key), receipt);
  await db.exec('reset role');
  assert.equal((await db.query('select calls from neo_private.fixture_native')).rows[0].calls, 1);
  const audit = await db.query('select environment, consumed_at is not null as consumed from neo_private.connect_campaign_operation_confirmations');
  assert.deepEqual(audit.rows, [{environment: 'production', consumed: true}]);
  assert.equal((await db.query('select enabled from neo_private.connect_production_operation_gate')).rows[0].enabled, false);
  await db.exec('set role authenticated');
  const pending = await run('preview', intent);
  await setFixture("update neo_private.connect_production_operation_previews set expires_at=clock_timestamp() where result is null");
  assert.deepEqual(await run('status', {id: pending.id}), {state: 'expired'});
  await assert.rejects(run('review', {id: pending.id}), /campaign_operation_expired/);
 } finally {
  await db.close();
 }
});
