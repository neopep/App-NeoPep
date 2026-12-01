import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewAppSettings} from '../src/app-settings-plan.mjs';
const settings={audience:'users',targets:['fixture'],weekdays:[5,1],opens_at:'08:00',closes_at:'24:00',
 popup_enabled:true,push_requested:false,priority:2,frequency_hours:24,max_views:3};
test('review only authorized audience and redact user identifiers',()=>{
 const result=reviewAppSettings(settings,new Set(['fixture']));
 assert.equal(result.target_count,1);
 assert.deepEqual(result.weekdays,[1,5]);
 assert.equal(JSON.stringify(result).includes('fixture'),false);
 assert.throws(()=>reviewAppSettings(settings,new Set()));
 assert.throws(()=>reviewAppSettings({...settings,ends_local:'2027-02-30T08:00'},new Set(['fixture'])));
});
