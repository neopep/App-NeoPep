import test from 'node:test';
import assert from 'node:assert/strict';
import {preparePublicationProposal,verifyPublicationConfirmation} from '../src/publication-proposal.mjs';
const now=Date.parse('2026-12-01T14:00:00Z');
const snapshot={environment:'test',actorId:'admin',campaignId:'campaign',publicationId:'draft',channel:'whatsapp',revision:2,
 status:'draft',draft:{blocks:[{type:'text',text:'fixture'}]},destinationIds:['group'],
 scheduledAt:[now+3600000,now+7200000]};
test('bind approval to actor, environment, content, schedule, targets and revision',async()=>{
 const proposal=await preparePublicationProposal(snapshot,now);
 assert.deepEqual(proposal.schedule,['2026-12-01 12:00','2026-12-01 13:00']);
 const receipt={fingerprint:proposal.fingerprint,actorId:'admin',environment:'test',expiresAt:now+10000};
 assert.deepEqual(await verifyPublicationConfirmation(snapshot,receipt,now),proposal);
 for(const override of [{campaignId:'other'},{revision:3},{draft:{blocks:[{text:'changed'}]}},{destinationIds:['other']},
  {scheduledAt:[now+5400000]},{environment:'production'}]){
  await assert.rejects(verifyPublicationConfirmation({...snapshot,...override},receipt,now));
 }
 await assert.rejects(verifyPublicationConfirmation(snapshot,receipt,now+10000));
 await assert.rejects(verifyPublicationConfirmation(snapshot,{...receipt,consumed:true},now));
});

test('weekly preview expands the exact dates and binds recurrence to the fingerprint',async()=>{
 const recurrent={...snapshot,scheduledAt:[now+3600000],weeklyCount:3};
 const proposal=await preparePublicationProposal(recurrent,now);
 assert.deepEqual(proposal.schedule,['2026-12-01 12:00','2026-12-08 12:00','2026-12-15 12:00']);
 assert.notEqual(proposal.fingerprint,(await preparePublicationProposal({...recurrent,weeklyCount:2},now)).fingerprint);
 await assert.rejects(preparePublicationProposal({...snapshot,weeklyCount:3},now),/INVALID_PROPOSAL/);
});
