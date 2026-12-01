import assert from 'node:assert/strict';
import {test} from 'node:test';
import {campaignStatus,projectWhatsAppResult} from '../src/campaign-status.mjs';
const cases=[
 [
  {
   "states": [
    "accepted"
   ],
   "message_count": 2,
   "receipt_count": 2,
   "sent_at": "2026-11-30"
  },
  "accepted_with_receipt"
 ],
 [
  {
   "states": [
    "accepted"
   ],
   "message_count": 2,
   "delivery_count": 2,
   "server_ack_count": 2
  },
  "delivered"
 ],
 [
  {
   "states": [
    "accepted"
   ],
   "message_count": 2,
   "server_ack_count": 2
  },
  "server_ack"
 ],
 [
  {
   "states": [
    "accepted"
   ],
   "message_count": 2,
   "delivery_count": 1,
   "send_error_count": 1
  },
  "partial"
 ],
 [
  {
   "states": [
    "accepted"
   ],
   "message_count": 2,
   "send_error_count": 2
  },
  "send_error"
 ],
 [
  {
   "states": [
    "accepted"
   ],
   "delivery_count": 1
  },
  "accepted"
 ],
 [
  {
   "states": [
    "waiting",
    "accepted"
   ],
   "deadline_reached": true
  },
  "deadline_reached"
 ],
 [
  {
   "states": [
    "waiting"
   ],
   "preparation_state": "reconnecting"
  },
  "reconnecting"
 ],
 [
  {
   "states": [
    "refused"
   ],
   "video_conversion_count": 1
  },
  "video_conversion_failed"
 ],
 [
  {
   "states": [
    "refused"
   ],
   "blocked_count": 1
  },
  "paused_previous_421"
 ],
 [
  {
   "states": [
    "accepted",
    "uncertain"
   ],
   "delivery_count": 2,
   "message_count": 2
  },
  "uncertain"
 ],
 [
  {
   "states": [
    "accepted",
    "unrecognized"
   ],
   "message_count": 2,
   "delivery_count": 2
  },
  "unknown"
 ],
 [
  {
   "states": [
    "waiting"
   ],
   "preparation_state": "delivered"
  },
  "queued"
 ],
 [
  {
   "states": [
    "accepted",
    "refused"
   ]
  },
  "partial"
 ],
 [
  {
   "states": [],
   "cancelled_at": "2026-11-30"
  },
  "cancelled"
 ]
];
for(const [input,want] of cases)test('operational status '+want,()=>assert.equal(campaignStatus(input,Date.parse('2026-12-01')),want));
test('group projection strips raw identity, receipt and members',()=>{const result=projectWhatsAppResult({"states":["accepted"],"group_results":[{"name":"Grupo A","states":["accepted"],"message_count":1,"delivery_count":1,"destination":"PRIVATE","raw_receipt":"PRIVATE","members":["PRIVATE"]}]});assert.equal(result.group_results[0].status,'delivered');assert(!JSON.stringify(result).includes('PRIVATE'));});
test('missing evidence is null',()=>assert.equal(projectWhatsAppResult({}).group_results,null));
test('group projection bounded and explicit',()=>{const result=projectWhatsAppResult({group_results:Array.from({length:31},()=>({}))});assert.equal(result.group_results.length,30);assert.equal(result.group_results_truncated,true);});
