import assert from 'node:assert/strict';
import {test} from 'node:test';
import {projectAppReport} from '../src/app-report.mjs';
const fixture={"eligible":12,"not_viewed":5,"views":11,"viewers":8,"eligible_viewers":7,"clickers":3,"push_accepted":6,"push_failed":1,"push_unavailable":2,"push_unauthorized":4,"push_pending":3,"rows":[{"name":"PRIVATE","email":"PRIVATE","user_id":"PRIVATE"}],"timeline":[{"user_id":"PRIVATE"}]};
test('official report retains totals, not identities',()=>{const r=projectAppReport(fixture,'production','c');assert.equal(r.eligible,12);assert.equal(r.push.accepted,6);assert.equal(r.clickers,3);assert(!JSON.stringify(r).includes('PRIVATE'));});
test('test popup does not imply measured clicks or push',()=>{const r=projectAppReport(fixture,'test','c');assert.equal(r.push,null);assert.equal(r.clickers,null);assert.equal(r.report_scope,'test_popup_only');});
test('invalid aggregate counts fail closed',()=>{for(const bad of [{...fixture,views:'11'},{...fixture,eligible:-1},{...fixture,viewers:null}])assert.throws(()=>projectAppReport(bad,'production','c'),/UPSTREAM_UNAVAILABLE/);});
