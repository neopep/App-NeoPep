import test from 'node:test';import assert from 'node:assert/strict';
import {collectiveNoticeUrl,requestedCollectiveNotice,collectPendingCollective} from '../dist/admin/collective-notices.mjs';
const id=n=>'a1000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=id(1),connection=id(2),batch=id(3);
const item={kind:'management_batch',owner,connectionId:connection,batchId:batch,title:'2 operações'};
test('deep link selects only authorized exact proposal; no cross-account or mismatched selection',()=>{
 const url=collectiveNoticeUrl(item,'https://app.neopep.com.br/');
 assert.equal(requestedCollectiveNotice(url,[item],owner),item);
 assert.equal(requestedCollectiveNotice(url,[item],id(4)),null);
 assert.equal(requestedCollectiveNotice(url,[],owner),null);
 assert.equal(requestedCollectiveNotice(url,[{...item,connectionId:id(8)}],owner),null);
 assert.throws(()=>collectiveNoticeUrl(item,'https://teste.app.neopep.com.br/'));
});
test('collective discovery uses only existing eligible connection, no mutation',async()=>{
 const calls=[];const cloud={user:{id:owner},connectAIAvailable:true,verifyConnectAISchedulingAdmin:async()=>true,
 connectAIConnections:async action=>{assert.equal(action,'list');return [{id:connection,expires_at:new Date(Date.now()+60000).toISOString(),scopes:['campaigns:read','campaigns:manage']},{id:id(9),expires_at:new Date(Date.now()+60000).toISOString(),scopes:['campaigns:read']}]},
 campaignManagementBatchBrowser:async c=>{assert.equal(c,connection);return async(name,phase,data)=>{calls.push(name);assert.equal(name,'inbox');assert.equal(phase,null);assert.equal(data.connection,connection);return {state:'ok',items:[{id:batch,count:2}]};}}};
 assert.deepEqual(await collectPendingCollective(cloud),[item]);assert.deepEqual(calls,['inbox']);
 assert.deepEqual(await collectPendingCollective(cloud,()=>false),[]);
 cloud.verifyConnectAISchedulingAdmin=async()=>false;assert.deepEqual(await collectPendingCollective(cloud),[]);
});
