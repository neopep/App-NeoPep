import assert from 'node:assert/strict';
import test from 'node:test';
import {patchProductionBatch} from '../src/production-batch-patch.mjs';
import {createProductionBatch, productionBatchContentDigest} from '../src/production-batch.mjs';

const id = n => '10000000-0000-4000-8000-' + String(n).padStart(12, '0');
const clock = Date.parse('2026-12-02T02:00:00Z'); // December 1 in São Paulo
const principal = {id: id(1), ownerId: id(2), environment: 'production', campaignAdmin: true, expiresAt: clock + 86400000,
  scopes: ['campaigns:read', 'campaigns:drafts', 'campaigns:app-drafts']};
const readOnly = {...principal, scopes: ['campaigns:read']};
const wa = {...principal, scopes: principal.scopes.slice(0, 2)};
const campaignId = id(3);
const guide = {guideVersion: 'fixture', guideReceipt: 'receipt'};
const makeItem = (n = 0) => ({publicationId: id(100 + n), requestId: id(200 + n), title: 'Title',
  blocks: [{id: id(300 + n), text: 'Synthetic content'}]});
const planned = (n, date = '2026-12-02') => ({...makeItem(n), date});
const planChunk = async items => ({
  items: items.map(({publicationId, requestId, date}) => ({publicationId, requestId, date})),
  contentDigest: await productionBatchContentDigest('whatsapp', campaignId, items)
});
const rule = {start: '2026-12-01', frequency: 'daily', times: ['09:00', '17:00'], days: [], count: 2};
const preview = {campaignId, publicationId: id(4), sourceRevision: 1, rule};
const saved = ({channel, campaign_id, items}) => ({channel, campaign_id,
  results: items.map(({publication_id}) => ({publication_id, revision: 1, status: 'draft_saved_or_reused'}))});
const dates = ({channel, campaign_id, publication_id, source_revision}) => ({
  channel, campaign_id, publication_id, source_revision, count: 2, dates: ['2026-12-01T09:00', '2026-12-01T17:00'],
  preview_only: true, destination_verified: false, timezone: 'America/Sao_Paulo',
  native_action: channel === 'app' ? 'repeat_drafts' : 'schedule'
});

async function fixture(overrides = {}) {
  const calls = [];
  const sessions = [];
  const checkpointKey = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(37),
    {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);
  const options = {batchEnabled: true, previewEnabled: true, checkpointKey, now: () => clock,
    authorizeCurrent: async () => true,
    sessionFor: async (...args) => { sessions.push(args); return 'synthetic-token'; },
    publishableKey: 'synthetic-key', guideVersion: guide.guideVersion,
    receipts: {verify: async (p, receipt) => p.campaignAdmin && receipt === guide.guideReceipt},
    request: async (url, init) => {
      const input = JSON.parse(init.body);
      calls.push({url, init, input});
      return Response.json(url.endsWith('recurrence_preview_v1') ? dates(input.p_data) : saved(input.p_data));
    }, ...overrides};
  return {calls, sessions, options, runtime: createProductionBatch(options)};
}

test('discovery and direct invocation enforce Production, channel scope, fresh gate, and guide', async () => {
  let allowApp = true;
  const {runtime, calls, sessions, options} = await fixture({authorizeCurrent: async (_, access) => allowApp || access.channel !== 'app'});
  assert.deepEqual(await createProductionBatch().listTools(principal), []);
  assert.equal((await runtime.listTools(principal)).length, 10);
  assert.equal((await createProductionBatch({...options, receipts: undefined}).listTools(principal)).length, 2);
  assert.deepEqual((await runtime.listTools(readOnly)).map(t => t.name), ['preview_recurrence_whatsapp', 'preview_recurrence_app']);
  assert.equal((await runtime.listTools(wa)).length, 6);
  for (const caller of [readOnly, wa, {...principal, environment: 'test'}, {...principal, revokedAt: 'today'},
    {...principal, scopes: 'campaigns:read campaigns:drafts campaigns:app-drafts'}]) {
    await assert.rejects(runtime.callTool(caller, 'save_text_batch_app', {campaignId, items: [makeItem()], ...guide}), /FORBIDDEN/);
  }
  allowApp = false;
  await assert.rejects(runtime.callTool(principal, 'preview_recurrence_app', preview), /FORBIDDEN/);
  await assert.rejects(runtime.callTool(principal, 'save_text_batch_whatsapp',
    {campaignId, items: [makeItem()], ...guide, guideReceipt: 'wrong'}), /GUIDE_REFRESH_REQUIRED/);
  assert.equal(calls.length, 0);
  assert.equal(sessions.length, 0);
});

test('saves exactly one bounded atomic RPC with neutral text drafts and matching receipts', async () => {
  const {runtime, calls, sessions} = await fixture();
  const items = Array.from({length: 6}, (_, i) => makeItem(i));
  const result = await runtime.callTool(principal, 'save_text_batch_app', {campaignId, items, ...guide});
  const [{url, init, input}] = calls;
  assert.match(url, /\/rpc\/neo_connect_ai_text_batch_v1$/);
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(input.p_connection_id, principal.id);
  assert.deepEqual(sessions[0], [principal.id, principal.ownerId, {feature: 'batch', channel: 'app', scopes: principal.scopes}]);
  assert.equal(input.p_data.channel, 'app');
  assert.equal(input.p_data.items.length, 6);
  assert.deepEqual(input.p_data.items[0], {publication_id: items[0].publicationId, request_id: items[0].requestId,
    revision: 0, draft: {title: 'Title', groups: [], audience: 'all', timezone: 'America/Sao_Paulo', planned_local: '',
      blocks: [{id: items[0].blocks[0].id, type: 'text', text: 'Synthetic content'}]}});
  assert.deepEqual(result.results.map(row => row.publicationId), items.map(item => item.publicationId));
  for (const bad of [[...items, makeItem(9)], [items[0], items[0]], [{...items[0], plannedLocal: '2026-12-02T09:00'}],
    [{...items[0], blocks: [{...items[0].blocks[0], albumId: id(9)}]}]]) {
    await assert.rejects(runtime.callTool(principal, 'save_text_batch_app', {campaignId, items: bad, ...guide}), /INVALID_BATCH_INPUT/);
  }
  assert.equal(calls.length, 1);
});

test('previews both native actions using read scope and validates recurrence bounds and receipt', async () => {
  const {runtime, calls} = await fixture();
  for (const [channel, action] of [['whatsapp', 'schedule'], ['app', 'repeat_drafts']]) {
    const result = await runtime.callTool(readOnly, 'preview_recurrence_' + channel, preview);
    assert.equal(result.nativeAction, action);
    assert.equal(result.destinationVerified, false);
    assert.equal(result.previewOnly, true);
    assert.equal(result.timezone, 'America/Sao_Paulo');
  }
  assert.ok(calls.every(({url}) => url.endsWith('/rpc/neo_connect_ai_recurrence_preview_v1')));
  assert.equal(calls[0].input.p_data.rule.end, '2027-02-28');
  for (const patch of [{start: '2026-11-30'}, {end: '2027-03-01'}, {count: 25}, {start: '2026-02-29'},
    {times: Array.from({length: 9}, (_, i) => '0' + i + ':00')}, {times: ['09:00', '09:00']},
    {frequency: 'weekly', days: [2], times: ['09:00'], day_times: {'3': '09:00'}}]) {
    await assert.rejects(runtime.callTool(readOnly, 'preview_recurrence_app', {...preview, rule: {...rule, ...patch}}), /INVALID_BATCH_INPUT/);
  }
  const weekly = {...rule, frequency: 'weekly', days: [2], times: ['09:00'], day_times: {'2': '09:00'}, count: 24};
  await runtime.callTool(readOnly, 'preview_recurrence_app', {...preview, rule: weekly});
  assert.deepEqual(calls.at(-1).input.p_data.rule.day_times, {'2': '09:00'});
});

test('signed plan resumes after runtime replacement, binds content and identity, and advances only on confirmed writes', async () => {
  const first = [planned(1)];
  const second = [planned(2)];
  const {runtime, calls, options} = await fixture();
  const chunks = await Promise.all([first, second].map(items => runtime.callTool(wa,
    'prepare_text_plan_chunk_whatsapp', {campaignId, items, ...guide})));
  assert.deepEqual(chunks, await Promise.all([first, second].map(planChunk)));
  const started = await runtime.callTool(wa, 'start_text_plan_whatsapp', {campaignId, chunks, ...guide});
  assert.equal(started.completedChunks, 0);
  assert.equal(calls.length, 0);
  const restarted = createProductionBatch(options);
  const args = {campaignId, checkpoint: started.checkpoint, items: first, ...guide};
  await assert.rejects(restarted.callTool({...wa, ownerId: id(8)}, 'resume_text_plan_whatsapp', args), /PLAN_CHECKPOINT_INVALID/);
  await assert.rejects(restarted.callTool(wa, 'resume_text_plan_whatsapp', {...args, campaignId: id(8)}), /PLAN_CHECKPOINT_INVALID/);
  await assert.rejects(restarted.callTool(principal, 'resume_text_plan_app', args), /PLAN_CHECKPOINT_INVALID/);
  await assert.rejects(restarted.callTool(wa, 'resume_text_plan_whatsapp',
    {...args, checkpoint: args.checkpoint.slice(0, -1) + (args.checkpoint.endsWith('0') ? '1' : '0')}), /PLAN_CHECKPOINT_INVALID/);
  for (const items of [second, [{...first[0], title: 'Changed'}], [{...first[0], date: '2026-12-03'}]]) {
    await assert.rejects(restarted.callTool(wa, 'resume_text_plan_whatsapp', {...args, items}), /PLAN_CHUNK_CHANGED/);
  }
  let attempts = 0;
  const uncertain = createProductionBatch({...options, request: async () => { attempts++; throw Error('network'); }});
  await assert.rejects(uncertain.callTool(wa, 'resume_text_plan_whatsapp', args), /BATCH_RESULT_UNCERTAIN/);
  assert.equal(attempts, 1);
  assert.equal(calls.length, 0);
  const next = await restarted.callTool(wa, 'resume_text_plan_whatsapp', args);
  assert.equal(next.completedChunks, 1);
  const replay = await restarted.callTool(wa, 'resume_text_plan_whatsapp', args);
  assert.deepEqual(next, replay);
  assert.deepEqual(calls[0].input, calls[1].input);
  assert.equal(calls[0].input.p_data.items[0].draft.planned_local, '');
  const done = await restarted.callTool(wa, 'resume_text_plan_whatsapp', {...args, checkpoint: next.checkpoint, items: second});
  assert.equal(done.completedChunks, 2);
  assert.equal(done.checkpoint, null);
});

test('manifest covers 60 items across 30 local dates and rejects excess, duplicates, and invalid dates', async () => {
  const {runtime} = await fixture();
  const chunks = await Promise.all(Array.from({length: 10}, (_, i) => planChunk(
    Array.from({length: 6}, (_, j) => planned(6 * i + j, i === 0 ? '2026-12-01' : '2026-12-30')))));
  const start = chunks => runtime.callTool(wa, 'start_text_plan_whatsapp', {campaignId, chunks, ...guide});
  assert.equal((await start(chunks)).totalItems, 60);
  await assert.rejects(start([...chunks, await planChunk([planned(60)])]), /INVALID_BATCH_INPUT/);
  await assert.rejects(start([chunks[0], chunks[0]]), /INVALID_BATCH_INPUT/);
  await assert.rejects(start([await planChunk([planned(65, '2026-12-31')])]), /INVALID_BATCH_INPUT/);
});

test('upstream SQL errors are sanitized and incorrect receipts cannot confirm progress', async () => {
  const {runtime} = await fixture({request: async () => Response.json({code: '40001', message: 'private'}, {status: 409})});
  await assert.rejects(runtime.callTool(readOnly, 'preview_recurrence_app', preview), {message: 'REVISION_CONFLICT'});
  const {runtime: invalidReceipt} = await fixture({request: async () => Response.json({campaign_id: campaignId})});
  await assert.rejects(invalidReceipt.callTool(wa, 'save_text_batch_whatsapp', {campaignId, items: [makeItem()], ...guide}),
    {message: 'BATCH_RESULT_UNCERTAIN'});
  await assert.rejects(invalidReceipt.callTool(readOnly, 'preview_recurrence_app', preview), {message: 'PREVIEW_NOT_CONFIRMED'});
});

test('candidate patch wires authenticated discovery, dispatch, guide and broker gates in a synthetic bundle', async () => {
  const source = `
const READ_SCOPE = "campaigns:read", DRAFT_SCOPE = "campaigns:drafts", appScope = "campaigns:app-drafts";
const guideVersion = "fixture";
const tools = [], nativeReads = [], writes = [], mediaWrites = [], appWrites = [], appTools = [], origins = [];
const withOAuth = value => value;
function createHandler({ appRuntime, guideReceipts }) {
  const allowedOrigins = new Set(origins);
  return async function (principal, method, params = {}) {
    const result2 = value => value;
    const args = params.arguments;
    const available = [...tools, ...nativeReads, ...writes, ...mediaWrites,...appWrites];
    const discoverable = [...appTools.map(t=>withOAuth(t,[READ_SCOPE,DRAFT_SCOPE,appScope]))];
    if (method === "tools/list") return discoverable;
    if (appTools.some(t=>t.name===params.name)) {
      return appRuntime(principal, params.name, args);
    }
    const value = {operations:[],restrictions:[]};
    return result2({ content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });
  };
}
async function broker(p, profile2, sql) {
  let result2;
  if (p === "/connection/read") {
    return null;
      } else if (p === "/environment/app-drafts") {
    return false;
  }
  return result2;
}
async function compose({profile2, env22, call, verify, request, guideReceipts}) {
  const enableDrafts = true, enableAppRead = true, enableApp = true;
  const appRuntime = null, appCopy = false, mediaRuntime = null;
  return createHandler({ appRuntime,appCopy,mediaRuntime, mediaOriginals: false, guideReceipts });
}
return {compose, broker};
`;
  assert.throws(() => patchProductionBatch(''), /Unexpected Production batch anchor/);
  const patched = patchProductionBatch(source);
  assert.throws(() => patchProductionBatch(patched), /Unexpected Production batch anchor/);
  const {compose, broker} = new Function('createProductionBatch', patched.slice(patched.indexOf('\n') + 1))(createProductionBatch);
  const profile2 = {name: 'production', project: 'fixture', resource: 'https://fixture.example/mcp'};
  const active = {...principal, expiresAt: Date.now() + 60000};
  const gates = {drafts_enabled: true, text_batch_enabled: true, recurrence_preview_enabled: true,
    app_read_enabled: true, app_drafts_enabled: true};
  const requests = [];
  const env22 = {NEO_CONNECT_AI_TEXT_BATCH: '1', NEO_CONNECT_AI_RECURRENCE_PREVIEW: '1',
    NEO_CONNECT_AI_SUPABASE_PUBLISHABLE_KEY: 'synthetic', NEO_CONNECT_AI_BATCH_CHECKPOINT_KEY: 'a'.repeat(32)};
  const setup = {
    profile2, env22, guideReceipts: {verify: async () => true},
    call: async (name, args) => {
      if (name === 'connection/read') return {...active, resource: profile2.resource};
      if (name === 'session/read') {
        assert.deepEqual(args, {id: active.id, ownerId: active.ownerId});
        return 'fixture-token';
      }
      return broker('/' + name, profile2, async (sql, project) => {
        assert.match(sql[0], /text_batch_enabled,recurrence_preview_enabled/);
        assert.equal(project, profile2.project);
        return [gates];
      });
    },
    verify: async (_, action) => {
      assert.equal(action, 'inspect');
      return {ownerId: active.ownerId, data: {id: active.id, scopes: active.scopes}};
    },
    request: async (url, init) => {
      requests.push(url);
      assert.equal(init.headers.Authorization, 'Bearer fixture-token');
      return Response.json(saved(JSON.parse(init.body).p_data));
    }
  };
  const inactive = await compose({...setup, env22: {}});
  assert.deepEqual(await inactive(active, 'tools/list'), []);
  const dispatch = await compose(setup);
  assert.equal((await dispatch(active, 'tools/list')).length, 10);
  const doc = await dispatch(active, 'tools/call', {name: 'get_publication_guide'});
  assert.equal(doc.structuredContent.operations.length, 10);
  const params = {name: 'save_text_batch_app', arguments: {campaignId, items: [makeItem()], ...guide}};
  assert.equal((await dispatch(active, 'tools/call', params)).structuredContent.results[0].revision, 1);
  gates.app_drafts_enabled = false;
  assert.equal((await dispatch(active, 'tools/list')).length, 6);
  assert.equal((await dispatch(active, 'tools/call', params)).content[0].text, 'FORBIDDEN');
  assert.equal(requests.length, 1);
});
