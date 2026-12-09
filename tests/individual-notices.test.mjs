import test from 'node:test';import assert from 'node:assert/strict';import {collectPendingManagement,collectiveNoticeUrl,requestedCollectiveNotice} from '../dist/admin/collective-notices.mjs';
const id=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('individual notice uses exact authorized pending proposal, paginates and refuses expired/foreign notices',async()=>{
 const owner=id(1),conn=id(2),pid=id(3);const expiry=new Date(Date.now()+100000).toISOString();
 const cloud={user:{id:owner},connectAIAvailable:true,verifyConnectAISchedulingAdmin:async()=>true,connectAIConnections:async()=>[{id:conn,expires_at:expiry,scopes:['campaigns:read','campaigns:publish']}],campaignManagementV82Browser:async()=>({enabled:true,listOptions:async ({connection_id,after})=>{assert.equal(connection_id,conn);return after?{state:'ok',next:null,items:[{id:pid,request_id:id(4),state:'pending',action:'replace_schedule',channel:'whatsapp',expires_at:expiry}]}:{state:'ok',next:id(5),items:[{id:id(6),request_id:id(7),state:'expired',channel:'whatsapp',expires_at:expiry}]};}})};
 const notices=await collectPendingManagement(cloud);assert.equal(notices.length,1);assert.equal(notices[0].proposalId,pid);
 const url=collectiveNoticeUrl(notices[0],'https://app.neopep.com.br/');assert.equal(requestedCollectiveNotice(url,notices,owner),notices[0]);assert.equal(requestedCollectiveNotice(url,notices,id(9)),null);assert.equal(requestedCollectiveNotice(url,[],owner),null);
 assert.deepEqual(await collectPendingManagement(cloud,()=>false),[]);
});
