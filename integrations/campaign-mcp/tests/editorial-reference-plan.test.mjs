import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewEditorialReferences} from '../src/editorial-reference-plan.mjs';

test('report stale offers and withdrawn references without leaking resolver fields',async()=>{
 const id='aaaaaaaa-0000-0000-0000-000000000000';
 const refs=[{type:'product',id,revision:'old'},{type:'document',id}];
 assert.deepEqual(await reviewEditorialReferences(refs,async ref=>ref.type==='product'
  ?{...ref,revision:'new',path:'private',user:'discard'}:null),[
  {type:'product',id,status:'changed'},{type:'document',id,status:'unavailable'}
 ]);
});
