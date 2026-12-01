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

test('caption validation matches the native editor for standalone, duplicate and product cases',async()=>{
 const {readFileSync}=await import('node:fs');
 const {runInNewContext}=await import('node:vm');
 const source=readFileSync(new URL('./fixtures/production-general-caption.js.txt',import.meta.url),'utf8');
 const native=runInNewContext(source+'\ngeneralCaptionPlan');
 const {reviewGeneralCaptions}=await import('../src/draft-plan.mjs');
 const caption=(marker,text)=>({id:id(marker),type:'text',text});
 const photo=image(first,'  Individual   ');
 const product={type:'product_draft',id:second,product_media:[{caption:' Individual '}]};
 for(const blocks of [
  [caption('01421000',' Separada ')],
  [photo,caption('01432001',' Geral ')],
  [photo,caption('01432001','Geral'),caption('01432002','Duplicada')],
  [photo,caption('01432001','   ')],
  [photo,caption('01432001','x'.repeat(1000))],
  [product,caption('01432001','www.fixture.invalid')],
  [product,caption('01432001',' Geral ')]
 ]){
  const expected=native(blocks);
  if(expected.error)assert.throws(()=>reviewGeneralCaptions(blocks),/INVALID_CAPTION/);
  else assert.deepEqual(reviewGeneralCaptions(blocks).filter(c=>c.targetId).map(c=>c.text),
   Array.from(expected.attachments.values(),c=>c.combined));
 }
});
