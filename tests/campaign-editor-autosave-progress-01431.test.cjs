const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const src=fs.readFileSync('dist/admin/campaign-editor.js','utf8');
const part=src.slice(src.indexOf('  function applyGeneralCaption('),src.indexOf('  function queueCaptionRepaint('));
function fixture(blocks,photo=null,text=''){
 let notices=[];const map=new Map();const api=new Function('draft','pendingGeneralCaptions','productPhotoEditing','message','tell','isGeneralCaption','generalCaptionPrefix','uuid','editing',part+';return {applyGeneralCaption,commitPhotoCaption,getPhoto:()=>productPhotoEditing};')({blocks},map,photo,{value:text},m=>notices.push(m),b=>b?.type==='text'&&b.id.startsWith('01421000-'),'01421000-',()=> '11111111-1111-4111-8111-111111111111',null);return {...api,blocks,map,notices};
}
test('legenda geral cria, atualiza e remove somente o texto associado',()=>{
 const f=fixture([{id:'photo',type:'image'},{id:'other',type:'text',text:'intacto'}]);
 assert.equal(f.applyGeneralCaption('photo','  A  '),true);assert.equal(f.blocks[1].text,'A');assert.equal(f.blocks.length,3);
 assert.equal(f.applyGeneralCaption('photo','B'),true);assert.equal(f.blocks[1].text,'B');assert.equal(f.blocks.length,3);
 assert.equal(f.applyGeneralCaption('photo',''),true);assert.equal(f.blocks[1].id,'other');assert.equal(f.blocks.length,2);
});
test('legenda individual mantém contrato e identidade da foto',()=>{
 const photo={id:'p',caption:'original'},b={id:'b',product_media:[photo]};
 const f=fixture([b],{block:b,photo},'  nova  ');assert.equal(f.commitPhotoCaption(),true);assert.equal(photo.caption,'nova');assert.equal(f.getPhoto(),null);
 const invalid=fixture([b],{block:b,photo},'https://example.com');assert.equal(invalid.commitPhotoCaption(),false);assert.equal(photo.caption,'nova');
 const empty=fixture([b],{block:b,photo},'');assert.equal(empty.commitPhotoCaption(),true);assert.equal(photo.caption,undefined);
});
test('legenda geral respeita limite e preserva bloco existente',()=>{
 const f=fixture(Array.from({length:32},(_,i)=>({id:String(i),type:'image'})));assert.equal(f.applyGeneralCaption('0','A'),false);assert.equal(f.blocks.length,32);
});
test('agendamento apresenta progresso real e exige confirmação',()=>{
 assert.match(src,/data-campaign-progress aria-label/);assert.match(src,/dialog.addEventListener\('focusout'/);assert.match(src,/if\(!flushCaptions\(\)\)return/);
 assert.match(src,/preparationView\('Imagem preparada',true\)/);assert.match(src,/preparationView\('Foto do produto preparada',true\)/);assert.match(src,/preparationView\('Campanha salva',true\)/);
 assert.match(src,/productWAConfirmation=\{localFingerprint,intent\}/);assert.match(src,/product_preview/);
});
