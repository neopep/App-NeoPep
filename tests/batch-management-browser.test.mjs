import test from 'node:test';
import assert from 'node:assert/strict';
import {createBatchReviewController,checkedBatchReceipt} from '../dist/admin/batch-management-browser.mjs';
const id=n=>'a1000000-0000-4000-8000-'+String(n).padStart(12,'0');
const fp='a'.repeat(64);
const summary={id:id(1),fingerprint:fp,count:2};
const items=[{id:id(2),channel:'app',native_fingerprint:'b'.repeat(64),intent:{action:'app_archive',campaign_id:id(12),expected_title:'App'}},
 {id:id(3),channel:'whatsapp',native_fingerprint:'c'.repeat(64),intent:{action:'wa_delete',campaign_id:id(13),expected_title:'WhatsApp'}}];
const review={...summary,state:'review_only',expires_at:new Date(Date.now()+60000).toISOString(),items};
const receipt={...summary,state:'recorded',items:items.map(x=>({id:x.id,channel:x.channel,receipt:{action:x.intent.action,campaign_id:x.intent.campaign_id,state:x.intent.action.endsWith('_archive')?'archived':'deleted'}}))};
function harness({badReview=false,uncertain=false,badReceipt=false}={}){
 const events=[];let active=true;
 const biometric={cancel(){events.push('cancel')},async prepare(){events.push('prepare')},async complete(){events.push('face');return id(90)}};
 const call=async(name,phase,data)=>{
  events.push(name+':'+phase);
  if(name==='inbox')return {state:'ok',items:[summary]};
  if(name==='review')return badReview?{...review,fingerprint:'d'.repeat(64)}:review;
  if(name==='individual'){const x=items.find(y=>y.id===data.id);return {id:x.id,action:x.intent.action,fingerprint:x.native_fingerprint,campaign_title:x.intent.expected_title};}
  if(phase==='arm')return {...summary,state:'armed_only'};
  if(phase==='confirm'){if(uncertain)throw Error('network');return badReceipt?{...receipt,count:1}:receipt;}
  if(phase==='status')return receipt;
  throw Error('unexpected');
 };
 return {events,controller:createBatchReviewController({connectionId:id(5),call,biometric,current:()=>active}),close:()=>{active=false}};
}
test('review prepares one challenge, only explicit confirm prompts Face ID',async()=>{
 const {controller,events}=harness();await controller.list();
 const r=await controller.review(summary);assert.equal(r.details.length,2);assert.ok(!events.includes('face'));
 assert.equal(await controller.confirm(),receipt);
 assert.equal(events.filter(x=>x==='face').length,1);assert.equal(events.filter(x=>x==='confirm:confirm').length,1);
 assert.ok(events.indexOf('individual:review')<events.indexOf('confirm:arm'));
 await assert.rejects(controller.confirm());
});
test('different manifest rejects before arm or biometric',async()=>{
 const {controller,events}=harness({badReview:true});await assert.rejects(controller.review(summary));
 assert.ok(!events.includes('confirm:arm'));assert.ok(!events.includes('face'));
});
test('uncertain response reconciles the same batch without repeating confirmation',async()=>{
 const {controller,events}=harness({uncertain:true});await controller.review(summary);assert.equal(await controller.confirm(),receipt);
 assert.equal(events.filter(x=>x==='confirm:confirm').length,1);assert.equal(events.filter(x=>x==='confirm:status').length,1);
});
test('incomplete receipt is not accepted as success',()=>{
 assert.throws(()=>checkedBatchReceipt({...receipt,count:1},review));
 assert.throws(()=>checkedBatchReceipt({...receipt,items:[receipt.items[0],receipt.items[0]]},review));
});
test('navigation prevents confirmation',async()=>{
 const {controller,events,close}=harness();await controller.review(summary);close();await assert.rejects(controller.confirm());
 // Existing biometric adapter checks its own current() before prompting.
 assert.ok(!events.includes('face'));assert.ok(!events.includes('confirm:confirm'));
});
