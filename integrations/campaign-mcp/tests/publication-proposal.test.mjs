import test from 'node:test';
import assert from 'node:assert/strict';
import {preparePublicationProposal,verifyPublicationConfirmation} from '../src/publication-proposal.mjs';
const now=Date.parse('2026-12-01T14:00:00Z');
const snapshot={environment:'teste',actorId:'admin',publicationId:'draft',channel:'whatsapp',revision:2,
 status:'draft',draft:{blocks:[{type:'text',text:'fixture'}]},destinationIds:['group'],
 scheduledAt:[now+3600000,now+7200000]};
test('bind approval to actor, environment, content, schedule, targets and revision',async()=>{
 const proposal=await preparePublicationProposal(snapshot,now);
 assert.deepEqual(proposal.schedule,['2026-12-01 12:00','2026-12-01 13:00']);
 const receipt={fingerprint:proposal.fingerprint,actorId:'admin',environment:'teste',expiresAt:now+10000};
 assert.deepEqual(await verifyPublicationConfirmation(snapshot,receipt,now),proposal);
 for(const override of [{revision:3},{draft:{blocks:[{text:'changed'}]}},{destinationIds:['other']},
  {scheduledAt:[now+5400000]},{environment:'production'}]){
  await assert.rejects(verifyPublicationConfirmation({...snapshot,...override},receipt,now));
 }
 await assert.rejects(verifyPublicationConfirmation(snapshot,receipt,now+10000));
 await assert.rejects(verifyPublicationConfirmation(snapshot,{...receipt,consumed:true},now));
});
