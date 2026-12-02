import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {replayProductionWorker} from '../../../release/connect-ai/central-20261201/production-worker-replay.mjs';

test('Production replay refuses both a wrong SHA and a renamed bundle without reviewed anchors',()=>{
 const wrongBundle='export default {fetch:()=>new Response("test")}';
 assert.throws(()=>replayProductionWorker(wrongBundle,'a'.repeat(64)),/PRODUCTION_WORKER_BASE_MISMATCH/);
 const validHash=createHash('sha256').update(wrongBundle).digest('hex');
 assert.throws(()=>replayProductionWorker(wrongBundle,validHash),/v21 rejected the source/);
});
