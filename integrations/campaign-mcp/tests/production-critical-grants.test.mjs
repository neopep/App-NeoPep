import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createProductionCriticalGrantVerifier} from '../src/production-critical-grants.mjs';

const scopes = ['campaigns:read', 'campaigns:manage'];
const principal = {environment:'production', id:'grant-id', ownerId:'owner-id', scopes};
const current = {...principal, campaignAdmin:true, expiresAt:200, sessionExpiresAt:150};

test('critical permissions require the requested scope in both the token and fresh grant with its gate', async () => {
 let grant = current;
 let gates = {'campaigns:manage':true, 'campaigns:publish':true, 'connect:control':true};
 let calls = 0;
 const authorize = createProductionCriticalGrantVerifier({
  readCurrentGrant: async (id, owner) => {
   assert.equal(id, principal.id);
   assert.equal(owner, principal.ownerId);
   calls++;
   return grant;
  },
  readGates: async () => gates,
  clock: () => 100
 });
 assert.equal(await authorize(principal, ['campaigns:manage']), true);
 assert.equal(await authorize(principal, ['campaigns:publish','campaigns:manage']), true);
 assert.equal(await authorize(principal, ['campaigns:publish']), false);
 assert.equal(await authorize(principal, ['connect:control']), false);
 assert.equal(await authorize({...principal, scopes:['campaigns:read','campaigns:publish']}, ['campaigns:publish']), false);
 gates = {'campaigns:manage':false};
 assert.equal(await authorize(principal, ['campaigns:manage']), false);
 gates = {'campaigns:manage':true};
 for (grant of [
  {...current, ownerId:'other'}, {...current, environment:'test'}, {...current, revokedAt:99},
  {...current, sessionExpiresAt:100}, {...current, expiresAt:100}, {...current, campaignAdmin:false}
 ]) assert.equal(await authorize(principal, ['campaigns:manage']), false);
 assert.equal(calls, 12);
});

test('unknown operations and broker outages fail closed', async () => {
 const authorize = createProductionCriticalGrantVerifier({
  readCurrentGrant: async () => {throw Error('private error');},
  readGates: async () => ({'campaigns:manage':true})
 });
 assert.equal(await authorize(principal, ['campaigns:manage']), false);
 assert.equal(await authorize(principal, ['campaigns:drafts']), false);
 assert.equal(await authorize({...principal, environment:'test'}, ['campaigns:manage']), false);
});
