import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createConverterReadiness} from '../../../release/connect-ai/central-20261201/converter-readiness.mjs';

test('bounded probe suppresses repeated calls while offline and recovers without restarting the Worker',async()=>{
 let calls=0,clock=0;
 const check=createConverterReadiness({timeoutMs:10,retryAfterMs:100,now:()=>clock,
  probe:signal=>++calls===1?new Promise(resolve=>signal.addEventListener('abort',()=>resolve(false))):true});
 assert.deepEqual(await Promise.all([check(),check()]),[false,false]);
 assert.equal(await check(),false);
 assert.equal(calls,1);
 clock=100;
 assert.equal(await check(),true);
 assert.equal(calls,2);
});
