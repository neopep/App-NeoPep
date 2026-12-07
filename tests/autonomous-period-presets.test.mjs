import test from 'node:test';import assert from 'node:assert/strict';import {autonomousPeriodPreset,autonomousOccurrencePresets,buildAutonomousTerms,indefiniteDurationCapability,matchesFutureScopeReceipt,renewableQuotaCapability,replacementCapability} from '../dist/admin/autonomous-schedule-admin.mjs';
const now=Date.parse('2026-12-07T01:24:59.999Z');
const base={channel:'whatsapp',campaigns:['11111111-1111-4111-8111-111111111111'],targets:['22222222-2222-4222-8222-222222222222:120000000000@g.us'],max:1,now};
test('presets use Brasília whole minutes, cross midnight/month and preserve seven-day server bound',()=>{
 for(const hours of [24,72,168]){
  const p=autonomousPeriodPreset(hours,now),t=buildAutonomousTerms({...base,...p});
  assert.equal(p.from,'2026-12-06T22:24');assert.equal(Date.parse(t.until)-Date.parse(t.from),hours*3600000);
  assert.ok(Date.parse(t.until)<=now+7*86400000);
 }
 assert.deepEqual(autonomousPeriodPreset(24,Date.parse('2026-12-31T23:59:59Z')),{from:'2026-12-31T20:59',until:'2027-01-01T20:59'});
});
test('invalid duration cannot create perpetual grant; quota is total, remains bounded',()=>{
 for(const bad of [0,1,169,Infinity,'indefinite',null])assert.throws(()=>autonomousPeriodPreset(bad,now),/invalid_period_preset/);
 assert.deepEqual(autonomousOccurrencePresets,[1,10,30,60]);
 for(const max of autonomousOccurrencePresets)assert.equal(buildAutonomousTerms({...base,...autonomousPeriodPreset(24,now),max}).max,max);
});

test('indefinite is explicit and bounded, never a magic date or unlimited quota',()=>{
 const x={...base,...autonomousPeriodPreset(24,now),indefinite:true,allowIndefinite:true};
 const terms=buildAutonomousTerms(x);assert.equal(terms.until,'infinity');assert.equal(terms.duration_mode,'until_revoked');assert.equal(terms.max,1);
 assert.throws(()=>buildAutonomousTerms({...x,allowIndefinite:false}),/invalid_scope/);assert.throws(()=>buildAutonomousTerms({...x,max:61}),/invalid_scope/);
 assert.equal(indefiniteDurationCapability({contract:'future_campaigns_v1',indefinite_duration:true}),true);
 assert.equal(indefiniteDurationCapability({indefinite_duration:true}),false);assert.equal(indefiniteDurationCapability({contract:'future_campaigns_v1',indefinite_duration:'true'}),false);
 assert.equal(matchesFutureScopeReceipt(terms,{...terms,max:60}),false);assert.equal(matchesFutureScopeReceipt(terms,terms),true);
});

test('renewable quota is an explicit reviewed mode only on indefinite duration',()=>{const x={...base,...autonomousPeriodPreset(24,now),indefinite:true,allowIndefinite:true,renewable:true,allowRenewable:true};const t=buildAutonomousTerms(x);assert.equal(t.quota_mode,'weekly_renewable');assert.throws(()=>buildAutonomousTerms({...x,indefinite:false}),/invalid_scope/);assert.throws(()=>buildAutonomousTerms({...x,allowRenewable:false}),/invalid_scope/);assert.equal(matchesFutureScopeReceipt(t,{...t,quota_mode:'other'}),false);assert.equal(renewableQuotaCapability({contract:'future_campaigns_v1',indefinite_duration:true,weekly_renewable_quota:true}),true);assert.equal(renewableQuotaCapability({contract:'future_campaigns_v1',indefinite_duration:true}),false);});

test('replacement terms require explicit server support and exact old-grant receipt',()=>{const id='11111111-1111-4111-8111-111111111111';const x={...base,...autonomousPeriodPreset(24,now),replacesGrantId:id,allowReplacement:true};const t=buildAutonomousTerms(x);assert.equal(t.replaces_grant_id,id);assert.throws(()=>buildAutonomousTerms({...x,allowReplacement:false}),/invalid_scope/);assert.throws(()=>buildAutonomousTerms({...x,replacesGrantId:'bad'}),/invalid_scope/);assert.equal(matchesFutureScopeReceipt(t,t),true);assert.equal(matchesFutureScopeReceipt(t,{...t,replaces_grant_id:'22222222-2222-4222-8222-222222222222'}),false);assert.equal(replacementCapability({contract:'future_campaigns_v1',replace_authorization:true}),true);assert.equal(replacementCapability({contract:'future_campaigns_v1'}),false);});
