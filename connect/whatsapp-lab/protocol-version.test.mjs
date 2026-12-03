import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createBaileysProvider} from './whatsapp-provider.mjs';
for(const latest of [true,false])test('protocol lookup '+latest,async()=>{let config,calls=0;const version=[2,3000,1056616254];const p=await createBaileysProvider({onQr(){},onState(){}},{load:async()=>[{fetchLatestWaWebVersion:async()=>({version,isLatest:latest}),default:c=>{calls++;config=c;return {ev:new EventEmitter(),end(){}}},initAuthCreds:()=>({}),DisconnectReason:{}},{default:()=>({})}]});await Promise.all([p.start(),p.start()]);assert.equal(calls,1);assert.deepEqual(config.version,latest?version:undefined);p.close();});
