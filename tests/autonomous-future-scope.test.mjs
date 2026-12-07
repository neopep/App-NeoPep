import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAutonomousTerms,autonomousUtc,futureCampaignCapability} from '../dist/admin/autonomous-schedule-admin.mjs';
const campaign='11111111-1111-4111-8111-111111111111';
const target='22222222-2222-4222-8222-222222222222:120000000000@g.us';
const base={channel:'whatsapp',campaigns:[campaign],targets:[target],from:'2026-12-07T10:00',until:'2026-12-08T10:00',max:3,now:Date.parse('2026-12-07T12:59:00Z')};
test('legacy scope is byte-compatible',()=>assert.deepEqual(buildAutonomousTerms(base),{whatsapp:[campaign],targets:{whatsapp:[target]},from:'2026-12-07T13:00:00Z',until:'2026-12-08T13:00:00Z',max:3}));
test('future scope is explicitly opt-in and closed by default',()=>{
 assert.throws(()=>buildAutonomousTerms({...base,futureCampaigns:true}),/invalid_scope/);
 assert.throws(()=>buildAutonomousTerms({...base,campaigns:[]}),/invalid_scope/);
 assert.deepEqual(buildAutonomousTerms({...base,campaigns:[],futureCampaigns:true,allowFutureCampaigns:true}),{whatsapp:[],targets:{whatsapp:[target]},from:'2026-12-07T13:00:00Z',until:'2026-12-08T13:00:00Z',max:3,future_campaigns:['whatsapp']});
});
test('app and whatsapp remain separate; existing campaigns may be included explicitly',()=>{
 const x=buildAutonomousTerms({...base,channel:'app',targets:['all'],futureCampaigns:true,allowFutureCampaigns:true});
 assert.deepEqual(x.app,[campaign]);assert.deepEqual(x.future_campaigns,['app']);assert.equal(x.whatsapp,undefined);
});
test('reject empty targets, duplicate selections, bad channel, quota and time window',()=>{
 for(const delta of [{targets:[]},{targets:[target,target]},{campaigns:[campaign,campaign]},{channel:'*'},{max:0},{max:61},{max:1.5},{until:'2026-12-16T10:00'},{from:'2026-12-06T10:00'},{until:'2026-12-07T09:00'}]){
  assert.throws(()=>buildAutonomousTerms({...base,...delta,futureCampaigns:true,allowFutureCampaigns:true}),/invalid_scope/);
 }
 assert.throws(()=>autonomousUtc('2026-02-31T10:00'),/invalid_local_time/);
});

test('new control appears only on explicit recognized live contract',()=>{for(const bad of [null,{},true,{future_campaigns:true},{contract:'future_campaigns_v1',future_campaigns:false},{contract:'future_campaigns_v1',future_campaigns:'true'},{contract:'future_campaigns_v2',future_campaigns:true}])assert.equal(futureCampaignCapability(bad),false);assert.equal(futureCampaignCapability({contract:'future_campaigns_v1',future_campaigns:true}),true);});
