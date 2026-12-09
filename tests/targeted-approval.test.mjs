import test from 'node:test';import assert from 'node:assert/strict';import {resolveRequestedManagementNotice,collectiveNoticeUrl} from '../dist/admin/collective-notices.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('direct approval checks only the named active connection, even with other connections and a collective notice',async()=>{
 const owner=id(1),connection=id(2),proposal=id(3),calls=[],expiry=new Date(Date.now()+60000).toISOString();
 const cloud={user:{id:owner},connectAIAvailable:true,verifyConnectAISchedulingAdmin:async()=>true,connectAIConnections:async()=>[4,5,2].map(n=>({id:id(n),expires_at:expiry,scopes:['campaigns:read','campaigns:manage','campaigns:publish']})),campaignManagementBatchBrowser:async c=>{calls.push(c);return async()=>({state:'ok',items:[{id:id(6),count:2}]});},campaignManagementV82Browser:async()=>({enabled:true,listOptions:async ({connection_id})=>{calls.push(connection_id);return {state:'ok',next:null,items:[{id:proposal,request_id:id(7),state:'pending',channel:'whatsapp',action:'replace_schedule',expires_at:expiry}]};}})};
 const href=collectiveNoticeUrl({kind:'management_single',connectionId:connection,proposalId:proposal},'https://app.neopep.com.br/');
 const result=await resolveRequestedManagementNotice(cloud,href);assert.equal(result.proposalId,proposal);assert.deepEqual(calls,[connection,connection]);calls.length=0;
 assert.equal(await resolveRequestedManagementNotice(cloud,href,()=>false),null);assert.equal(calls.length,0);
 assert.equal(await resolveRequestedManagementNotice(cloud,href.replace(proposal,id(9))),null);
 assert.equal(await resolveRequestedManagementNotice(cloud,href.replace(connection,id(10))),null);
});
