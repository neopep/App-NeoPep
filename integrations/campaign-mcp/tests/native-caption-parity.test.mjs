import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {prepareFirstPhotoCaption} from '../src/draft-plan.mjs';

const source=readFileSync(new URL('../../../dist/admin/campaign-editor.js',import.meta.url),'utf8');
const render=runInNewContext(source.slice(source.indexOf(' const generalCaptionPrefixes='),source.indexOf(' const originalExt='))+'\ngeneralCaptionPlan');
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const markerId='01432001-0000-4000-8000-000000000001';
function intent(blocks){
 const campaignId=id(1),publicationId=id(2),channel='whatsapp',revision=4;
 return {campaignId,publicationId,channel,revision,requestId:id(3),markerId,targetId:blocks[0].id,
  text:'Legenda geral',current:{campaignId,publicationId,channel,revision,status:'draft',editorId:id(9),
   draft:{planned_local:'2027-01-01T10:00',blocks}}};
}

test('native editor folds the AI marker into the first album photo and preserves order',()=>{
 const photos=[{id:id(4),type:'image',album_id:id(8),text:'Primeira'},
  {id:id(5),type:'image',album_id:id(8),text:'Segunda'}];
 const input=intent([...photos,{id:id(6),type:'document',ref:id(7)}]);
 const saved=prepareFirstPhotoCaption(input).p_data.draft;
 const reopened=JSON.parse(JSON.stringify(saved));
 const rendered=render(reopened.blocks);
 assert.equal(rendered.error,'');
 assert.equal(rendered.blocks[0].text,'Primeira\n\nLegenda geral');
 assert.equal(rendered.blocks[1].text,'Segunda');
 assert.equal(rendered.blocks[2].ref,id(7));
 assert.equal(saved.planned_local,input.current.draft.planned_local);
 assert.equal(input.current.draft.blocks.length,3);
 assert.throws(()=>prepareFirstPhotoCaption({...input,targetId:id(5)}),/INVALID_DRAFT/);
});

test('product uses its native writer, preserving gallery fields and rejecting injected URLs',()=>{
 const input=intent([{id:id(4),type:'product_draft',product_media:[{caption:'Foto 1'},{caption:'Foto 2'}]}]);
 const op=prepareFirstPhotoCaption(input);
 assert.equal(op.p_action,'product_save');
 assert.equal(op.p_data.editor_id,id(9));
 const result=render(op.p_data.draft.blocks);
 assert.equal(result.blocks[0].product_media[0].caption,'Foto 1\n\nLegenda geral');
 assert.equal(result.blocks[0].product_media[1].caption,'Foto 2');
 assert.throws(()=>prepareFirstPhotoCaption({...input,text:'https://example.invalid'}),/INVALID_DRAFT/);
 assert.throws(()=>prepareFirstPhotoCaption({...input,revision:3}),/INVALID_DRAFT/);
});
