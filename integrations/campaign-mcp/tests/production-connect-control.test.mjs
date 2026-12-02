import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';
import {createCampaignReader} from '../src/campaign-reader.mjs';
import {productionProfile} from '../src/environments.mjs';

const {PGlite} = createRequire(import.meta.url)('@electric-sql/pglite');
const candidate = readFileSync(new URL(
  '../../../release/connect-ai/central-20261201/windows-control.production.candidate.sql',
  import.meta.url
), 'utf8');
const owner = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const connection = '20000000-0000-4000-8000-000000000001';
const device = '30000000-0000-4000-8000-000000000001';
const link = '40000000-0000-4000-8000-000000000001';
const requestId = '50000000-0000-4000-8000-000000000001';
const issuer = productionProfile.supabaseOrigin + '/auth/v1';

async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema neo_private;
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('fixture.actor', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql as $$
      select jsonb_build_object('iss', current_setting('fixture.issuer', true))
    $$;
    create function neo_private.campaign_admin_allowed() returns boolean language sql as $$
      select current_setting('fixture.admin', true) = 'yes'
    $$;
    create table neo_private.connect_ai_environment(project_ref text);
    insert into neo_private.connect_ai_environment values ('${productionProfile.project}');
    create table neo_private.connect_ai_connections(
      id uuid, owner_id uuid, revoked_at timestamptz, expires_at timestamptz, scopes text[]
    );
    create table neo_private.connect_ai_sessions(connection_id uuid, expires_at timestamptz);
    insert into neo_private.connect_ai_connections values
      ('${connection}', '${owner}', null, now() + interval '1 hour', array['campaigns:read']);
    insert into neo_private.connect_ai_sessions values ('${connection}', now() + interval '1 hour');
    create table neo_private.connect_devices(
      id uuid, owner_id uuid, state text, version text, label text, last_seen timestamptz
    );
    insert into neo_private.connect_devices values
      ('${device}', '${owner}', 'approved', '0.2.36', 'Fixture Windows', now());
    create table neo_private.connect_wa_connections(
      id uuid, owner_id uuid, device_id uuid, status text, label text,
      last_seen_at timestamptz, last_synced_at timestamptz
    );
    insert into neo_private.connect_wa_connections values
      ('${link}', '${owner}', '${device}', 'connected', 'Fixture WhatsApp', now(), now());
    create table neo_private.campaign_wa_official_config(
      singleton boolean, enabled boolean, owner_id uuid, connection_id uuid, group_jid text
    );
    insert into neo_private.campaign_wa_official_config values (true, true, '${owner}', '${link}', null);
    create function neo_private.campaign_wa_sync_catalog(p_owner uuid)
    returns table(id text, name text, state text) language sql as $$
      select * from (values
        ('${link}:synthetic-eligible', 'Active', 'eligible'),
        ('${link}:synthetic-disconnected', 'Disconnected', 'disconnected'),
        ('${link}:synthetic-stale', 'Stale', 'stale'),
        ('${link}:synthetic-unavailable', 'Unavailable', 'unavailable'),
        ('${other}:synthetic-unofficial', 'Unofficial', 'eligible')
      ) as groups(id, name, state) where p_owner = '${owner}'
    $$;
    create table neo_private.fixture_calls(action text, body jsonb);
    create function neo_private.connect_wa_reconnect_admin(action text, body jsonb)
    returns jsonb language plpgsql as $$
    begin
      insert into neo_private.fixture_calls values (action, body);
      if action = 'wa_reconnect_request' then
        return jsonb_build_object('id', body->'request_id', 'state', 'queued');
      end if;
      return jsonb_build_array(jsonb_build_object(
        'id', '${requestId}', 'state', 'failed', 'result', 'synthetic-private-result',
        'device_id', '${device}', 'connection_id', '${link}', 'command', 'reconnect'
      ));
    end
    $$;
    create function public.neo_connect_admin(action text, body jsonb)
    returns jsonb language sql as $$
      select neo_private.connect_wa_reconnect_admin(action, body)
    $$;
  `);

  // Exercise the real preflight first, then pin the definitions of the local RPC doubles.
  await assert.rejects(db.exec(candidate), /windows_control_base_changed/);
  await db.exec('rollback');
  const {rows: [hashes]} = await db.query(`
    select md5(pg_get_functiondef('public.neo_connect_admin(text,jsonb)'::regprocedure)) as admin,
      md5(pg_get_functiondef('neo_private.connect_wa_reconnect_admin(text,jsonb)'::regprocedure)) as reconnect
  `);
  await db.exec(candidate
    .replaceAll('99ebbd9613cdfc6a6e154a26ffd135b3', hashes.admin)
    .replaceAll('c822c9dbce08890ada59b65ef7527765', hashes.reconnect));

  async function asActor(actor = owner, tokenIssuer = issuer, admin = 'yes') {
    await db.exec('reset role');
    await db.query(`
      select set_config('fixture.actor', $1, false), set_config('fixture.issuer', $2, false),
        set_config('fixture.admin', $3, false)
    `, [actor, tokenIssuer, admin]);
    await db.exec('set role authenticated');
  }

  async function call(action, data = {}) {
    const {rows: [{result}]} = await db.query(
      'select public.neo_connect_ai_windows_v1($1, $2, $3) as result',
      [connection, action, JSON.stringify(data)]
    );
    return result;
  }

  return {db, asActor, call};
}

test('Windows candidate defaults off and requires Production issuer, admin, owner and active session', async t => {
  const {db, asActor, call} = await fixture(t);
  await db.exec('set role anon');
  await assert.rejects(call('groups'), /permission denied for function/);
  await asActor();
  await assert.rejects(call('groups'), /connect_ai_windows_disabled/);

  await db.exec('reset role; update neo_private.connect_ai_environment set windows_control_enabled = true');
  await asActor(owner, 'https://fixture.invalid/auth/v1');
  await assert.rejects(call('groups'), /connect_ai_admin_required/);
  await asActor(owner, issuer, 'no');
  await assert.rejects(call('groups'), /connect_ai_admin_required/);
  await asActor(other);
  await assert.rejects(call('groups'), /connect_ai_scope_required/);
  await asActor();
  assert.deepEqual(await call('groups'), [
    {name: 'Active', state: 'eligible'},
    {name: 'Disconnected', state: 'disconnected'},
    {name: 'Stale', state: 'stale'},
    {name: 'Unavailable', state: 'unavailable'}
  ]);
  await assert.rejects(call('groups', {owner_id: other}), /connect_ai_windows_invalid/);
  await db.exec("reset role; update neo_private.connect_ai_sessions set expires_at = now() - interval '1 second'");
  await asActor();
  await assert.rejects(call('groups'), /connect_ai_scope_required/);
});

test('Windows control checks consent, device version and binding before calling the native RPC', async t => {
  const {db, asActor, call} = await fixture(t);
  const payload = {device_id: device, connection_id: link, request_id: requestId};
  await db.exec('update neo_private.connect_ai_environment set windows_control_enabled = true');
  await asActor();
  await assert.rejects(call('reconnect', payload), /connect_ai_control_scope_required/);
  await db.exec(`
    reset role;
    update neo_private.connect_ai_connections set scopes = array['campaigns:read', 'connect:control'];
    update neo_private.connect_devices set version = '0.2.29'
  `);
  await asActor();
  await assert.rejects(call('sync_groups', payload), /connect_ai_device_unavailable/);
  await assert.rejects(call('reconnect', {...payload, connection_id: other}), /connect_ai_binding_changed/);
  await db.exec(`
    reset role;
    update neo_private.connect_devices set version = '0.2.36';
    insert into neo_private.connect_wa_connections (id, owner_id, device_id, status)
      values ('${other}', '${owner}', '${device}', 'connected')
  `);
  await asActor();
  await assert.rejects(call('reconnect', payload), /connect_ai_binding_changed/);
  await db.exec(`reset role; update neo_private.connect_wa_connections set status = 'revoked' where id = '${other}'`);
  await asActor();
  for (const action of ['reconnect', 'sync_groups']) {
    assert.deepEqual(await call(action, payload), {request_id: requestId, state: 'queued'});
  }
  assert.deepEqual(await call('command_status'), [{
    request_id: requestId, device_id: device, connection_id: link, command: 'reconnect',
    state: 'failed', result: null, created_at: null, expires_at: null
  }]);
  await db.exec('reset role');
  const {rows} = await db.query('select action, body from neo_private.fixture_calls order by ctid');
  assert.deepEqual(rows, [
    {action: 'wa_reconnect_request', body: {id: device, request_id: requestId, command: 'reconnect'}},
    {action: 'wa_reconnect_request', body: {id: device, request_id: requestId, command: 'sync_groups'}},
    {action: 'wa_reconnect_status', body: {}}
  ]);
});

test('Production destination listing issues selectors only for currently eligible groups', async () => {
  const principal = {
    id: connection, ownerId: owner, environment: 'production',
    campaignAdmin: true, scopes: ['campaigns:read']
  };
  const group = {id: 'synthetic-connection:synthetic-group', name: 'Group', state: 'eligible'};
  const read = createCampaignReader({
    profile: productionProfile, publishableKey: 'fixture',
    sessionFor: async (id, actor) => {
      assert.equal(id, connection);
      assert.equal(actor, owner);
      return 'fixture-token';
    },
    request: async (url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer fixture-token');
      if (url === productionProfile.supabaseOrigin + '/auth/v1/user') return Response.json({id: owner});
      assert.equal(url, productionProfile.supabaseOrigin + '/rest/v1/rpc/neo_campaign_wa_sync');
      assert.deepEqual(JSON.parse(options.body), {p_action: 'catalog', p_id: null, p_data: {}});
      return Response.json([
        {...group, members: ['synthetic-member']},
        {name: 'Missing ID', state: 'eligible'},
        {id: 'synthetic-offline', name: 'Disconnected', state: 'disconnected'},
        {id: 'synthetic-unavailable', name: 'Unavailable', state: 'unavailable'}
      ]);
    }
  });
  const args = {channel: 'whatsapp'};
  const first = await read(principal, 'list_destinations', args);
  const selector = first.items[0].selector;
  assert.match(selector, /^[a-f0-9]{64}$/);
  assert.deepEqual(first, {
    items: [{name: 'Group', state: 'eligible', selector}, {name: 'Missing ID', state: 'eligible'}],
    selection_limit: 30
  });
  group.state = 'stale';
  assert.deepEqual(await read(principal, 'list_destinations', args), {
    items: [{name: 'Group', state: 'stale'}, {name: 'Missing ID', state: 'eligible'}],
    selection_limit: 30
  });
});

test('private control adapter does not interpret a lease as reconnection',async()=>{
 const {createProductionConnectControl}=await import('../src/production-connect-control.mjs');
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 let calls=0, approved=false;
 const p={environment:'production',campaignAdmin:true,id:id(1),ownerId:id(2),scopes:['campaigns:read']};
 const args={deviceId:id(3),connectionId:id(4),requestId:id(5),confirmed:true};
 const control=createProductionConnectControl({enabled:true,authorizeCurrent:async()=>true,authorizeControl:async(_p,scopes)=>{
  assert.deepEqual(scopes,['connect:control']);return approved;
 },rpc:async(_p,name,request)=>{
  calls++;
  assert.equal(name,'neo_connect_ai_windows_v1');
  assert.deepEqual(request,{p_connection_id:p.id,p_action:'reconnect',p_data:{device_id:id(3),connection_id:id(4),request_id:id(5)}});
  return {request_id:id(5),state:'claimed'};
 }});
 await assert.rejects(control(p,'reconnect',args),/FORBIDDEN/);
 p.scopes.push('connect:control');
 await assert.rejects(control(p,'reconnect',args),/FORBIDDEN/);
 approved=true;
 await assert.rejects(control(p,'reconnect',{...args,confirmed:false}),/INVALID_COMMAND/);
 assert.deepEqual(await control(p,'reconnect',args),{requestId:id(5),state:'claimed',connected:false});
 assert.equal(calls,1);
});
