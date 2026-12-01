import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareCompositionEdit} from '../src/draft-plan.mjs';

const id=n=>n+'-0000-0000-0000-000000000000';
const first=id('aaaaaaaa'),second=id('bbbbbbbb'),marker=id('01432001');
const image=(id,text)=>({id,type:'image',album_id:'cccccccc-0000-0000-0000-000000000000',text});
const current={revision:3,status:'draft',channel:'whatsapp',draft:{blocks:[image(first,'Foto A'),image(second,'Foto B')]}};

test('move photos with their captions and retain the native general caption marker',()=>{
 const result=prepareCompositionEdit({current,revision:3,orderedIds:[second,first,marker],textBlocks:[{id:marker,text:'Geral'}]});
 assert.equal(result.draft.blocks[2].id,marker);
 assert.equal(result.draft.blocks[0].text,'Foto B');
 assert.equal(result.captions[0].text,'Foto B\n\nGeral');
 assert.equal(result.captions[0].targetId,second);
 assert.equal(current.draft.blocks[0].id,first);
});

test('reject stale revisions, split albums and editing an image as text',()=>{
 for(const edit of [{revision:2,orderedIds:[first,second]},{orderedIds:[first,marker,second],textBlocks:[{id:marker,text:'Geral'}]},
 {orderedIds:[first,second],textBlocks:[{id:first,text:'inválido'}]}]){
  assert.throws(()=>prepareCompositionEdit({current,revision:3,...edit}));
 }
});
