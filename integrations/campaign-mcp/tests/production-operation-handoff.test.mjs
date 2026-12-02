import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createProductionOperationHandoff} from '../src/production-operation-handoff.mjs';

const id = '00000000-0000-0000-0000-000000000001';
const principal = {environment: 'production', campaignAdmin: true, id, ownerId: id,
 scopes: ['campaigns:read', 'campaigns:publish']};
const schedule = {channel: 'whatsapp', action: 'schedule', campaign_id: id, publication_id: id};
const result = {channel: 'whatsapp', preview_id: id};

test('Production handoff is closed by default and fails validation before calling RPC', async () => {
 const rpc = () => assert.fail('RPC must not be called');
 const run = createProductionOperationHandoff({enabled: true, authorizeCurrent: async () => true, rpc});
 const prepare = 'prepare_operation_handoff';
 await assert.rejects(createProductionOperationHandoff({rpc})(principal, prepare, schedule), /CAPABILITY_UNAVAILABLE/);
 await assert.rejects(run({...principal, environment: 'test'}, prepare, schedule), /FORBIDDEN/);
 await assert.rejects(run({...principal, scopes: ['campaigns:read', 'campaigns:drafts']}, prepare, schedule), /FORBIDDEN/);
 await assert.rejects(run(principal, prepare, {...schedule, confirmed: true}), /INVALID_INPUT/);
 await assert.rejects(run(principal, prepare, {...schedule, channel: 'app'}), /INVALID_INPUT/);
 await assert.rejects(run(principal, 'confirm', result), /CAPABILITY_UNAVAILABLE/);
 await assert.rejects(run(principal, prepare, {channel: 'whatsapp', campaign_id: id,
  action: 'schedule_batch', publication_ids: [id, id]}), /INVALID_INPUT/);
 await assert.rejects(run({...principal, scopes: ['campaigns:read', 'campaigns:manage']}, prepare,
  {...schedule, action: 'resume', expected_enabled: false}), /FORBIDDEN/);
});

test('Production handoff calls only preview and status and projects public fields', async () => {
 const calls = [];
 const run = createProductionOperationHandoff({enabled: true, authorizeCurrent: async () => true, rpc: async (actor, phase, data) => {
  assert.equal(actor, principal);
  calls.push({phase, data});
  if (phase === 'preview') return {id, messages: ['private snapshot'], fingerprint: 'private'};
  return {state: 'registered', publications: [{state: 'registered', publication_id: id, batch_id: id, draft: 'private'}],
   series_id: id, private: true};
 }});
 const preview = await run(principal, 'prepare_operation_handoff', schedule);
 assert.deepEqual(Object.keys(preview).sort(), ['instruction', 'preview_id', 'state']);
 assert.equal(preview.preview_id, id);
 assert.equal(preview.state, 'pending');
 assert.match(preview.instruction, /app\.neopep\.com\.br/);
 assert.deepEqual(await run(principal, 'get_operation_result', result), {
  state: 'registered', series_id: id, publications: [{state: 'registered', publication_id: id, batch_id: id}]
 });
 assert.deepEqual(calls, [
  {phase: 'preview', data: {action: 'schedule', campaign_id: id, publication_id: id}},
  {phase: 'status', data: {id}}
 ]);
});

test('invalid native receipts are rejected', async () => {
 const run = createProductionOperationHandoff({enabled: true, authorizeCurrent: async () => true, rpc: async () => ({state: 'registered'})});
 await assert.rejects(run(principal, 'prepare_operation_handoff', schedule), /UPSTREAM_UNAVAILABLE/);
 await assert.rejects(run(principal, 'get_operation_result', result), /UPSTREAM_UNAVAILABLE/);
});

test('handoff rejects revoked grants and rechecks current scope before preview or receipt', async () => {
 const calls = [];
 const run = createProductionOperationHandoff({
  enabled: true,
  authorizeCurrent: async (actor, scopes) => {
   calls.push([actor.id, scopes]);
   return false;
  },
  rpc: () => assert.fail('Revoked grant cannot reach the RPC')
 });
 await assert.rejects(run({...principal, revoked: true}, 'prepare_operation_handoff', schedule), /FORBIDDEN/);
 await assert.rejects(run(principal, 'prepare_operation_handoff', schedule), /FORBIDDEN/);
 await assert.rejects(run(principal, 'get_operation_result', result), /FORBIDDEN/);
 assert.deepEqual(calls, [[id, ['campaigns:publish']], [id, ['campaigns:publish', 'campaigns:manage']]]);
});

test('App handoff supports only native proposals and status with a current publish grant', async () => {
 let granted = true;
 const calls = [];
 const run = createProductionOperationHandoff({
  enabled: true,
  authorizeCurrent: async (_actor, scopes) => granted && scopes.length === 1 && scopes[0] === 'campaigns:publish',
  rpc: () => assert.fail('App must never invoke WhatsApp RPC'),
  appRpc: async (_actor, phase, data) => {
   calls.push([phase, data]);
   return phase === 'preview' ? {id, snapshot:{private:true}} : {state:'registered', batch_id:id};
  }
 });
 const command = {...schedule, channel:'app', request_id:id};
 assert.equal((await run(principal, 'prepare_operation_handoff', command)).preview_id, id);
 assert.deepEqual(await run(principal, 'get_operation_result', {...result, channel:'app'}), {state:'registered', batch_id:id});
 await assert.rejects(run(principal, 'prepare_operation_handoff', {...command, confirmed:true}), /INVALID_INPUT/);
 await assert.rejects(run(principal, 'confirm', command), /CAPABILITY_UNAVAILABLE/);
 granted = false;
 await assert.rejects(run(principal, 'get_operation_result', {...result, channel:'app'}), /FORBIDDEN/);
 assert.deepEqual(calls, [
  ['preview', {action:'app_schedule', campaign_id:id, publication_id:id, request_id:id}],
  ['status', {id}]
 ]);
});
