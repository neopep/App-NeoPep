import assert from 'node:assert/strict';
import test from 'node:test';
import {createMediaStageTrace} from './media-stage-trace.mjs';

const stages = ['upload_chat_jpeg', 'inspect_ticket', 'verified_plan', 'inspect_upload',
  'validate_full', 'authorize_current', 'broker_session', 'broker_claim', 'storage_put'];

for (const failedStage of stages) {
  test('records failure without a retry or private values at ' + failedStage, async () => {
    const events = [];
    const trace = createMediaStageTrace(event => events.push(event));
    const original = new Error('private-token https://files.example/signed');
    let reached = [];
    const run = async () => {
      for (const stage of stages) {
        await trace(stage, () => {
          reached.push(stage);
          if (stage === failedStage) throw original;
          return {bytes: 450716, file: 'private-name'};
        });
      }
    };
    await assert.rejects(run, error => error === original);
    assert.deepEqual(reached, stages.slice(0, stages.indexOf(failedStage) + 1));
    assert.deepEqual(events.at(-1), {event:'MEDIA_UPLOAD_STAGE', stage:failedStage, outcome:'failed'});
    assert.doesNotMatch(JSON.stringify(events), /private|https|450716/);
  });
}

test('records authorization denial while preserving the original false result', async () => {
  const events = [];
  const denied = await createMediaStageTrace(event => events.push(event))('authorize_current', async () => false, value => value === true);
  assert.equal(denied, false);
  assert.equal(events.at(-1).outcome, 'rejected');
});

test('logging failure leaves the operation unchanged', async () => {
  let calls = 0;
  const trace = createMediaStageTrace(() => { throw new Error('sink unavailable'); });
  assert.equal(await trace('validate_full', async () => (++calls, true)), true);
  assert.equal(calls, 1);
});
