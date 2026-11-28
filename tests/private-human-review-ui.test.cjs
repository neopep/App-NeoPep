'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{parseHTML}=require('linkedom');
const root='tests/fixtures/private-human-review/';
function setup(host='127.0.0.1'){
 const {window}=parseHTML(fs.readFileSync(root+'index.html','utf8'));
 const document=window.document,get=id=>document.getElementById(id);
 // Linkedom does not implement all native select setters; reflect selections explicitly.
 for(const select of document.querySelectorAll('select')){
  Object.defineProperty(select,'value',{configurable:true,get(){return this.querySelector('option[selected]')?.getAttribute('value')??this.querySelector('option')?.getAttribute('value')??'';},set(value){for(const option of this.querySelectorAll('option')){if(option.getAttribute('value')===value)option.setAttribute('selected','');else option.removeAttribute('selected');}}});
 }
 const fire=(id,type='click')=>get(id).dispatchEvent(new window.Event(type,{bubbles:true,cancelable:true}));
 const select=(id,value)=>{get(id).value=value;fire(id,'change');};
 vm.runInNewContext(fs.readFileSync(root+'review.js','utf8'),{document,location:{hostname:host,protocol:'https:'}});
 return {get,fire,select,document};
}
test('review preview refuses nonlocal hosts and cannot connect externally',()=>{
 const s=setup('app.neopep.com.br');
 assert.equal(s.get('workspace').hidden,true);
 assert.match(s.get('status').textContent,/restrita/);
 const csp=s.document.querySelector('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
 assert.match(csp,/connect-src 'none'/);
 assert.match(csp,/form-action 'none'/);
});
test('only designated simulated reviewer records findings; reassignment and versions preserve history',()=>{
 const {get,fire,select}=setup();
 assert.equal(get('record').disabled,true);
 select('reviewer','a');fire('assign');
 assert.match(get('responsible').textContent,/Revisor A/);
 select('actor','b');assert.equal(get('assign').disabled,true);assert.equal(get('review').hidden,true);
 get('opinion').value='Tentativa não autorizada';fire('review','submit');
 assert.equal(get('history').children.length,0);
 select('actor','a');assert.equal(get('record').disabled,false);
 get('opinion').value='';fire('review','submit');assert.equal(get('history').children.length,0);
 get('opinion').value='<b>Texto fictício</b>';fire('review','submit');
 assert.equal(get('history').children.length,1);assert.equal(get('history').querySelector('b'),null);
 assert.match(get('history').textContent,/<b>Texto fictício<\/b>/);
 select('actor','principal');fire('change');
 assert.match(get('version').textContent,/2/);assert.match(get('finding').textContent,/Aguardando/);
 assert.equal(get('history').children.length,1);
 select('reviewer','b');fire('assign');
 select('actor','a');assert.equal(get('review').hidden,true);
 get('opinion').value='Antigo responsável';fire('review','submit');assert.equal(get('history').children.length,1);
 select('actor','b');get('opinion').value='Parecer da versão 2';select('decision','needs_changes');fire('review','submit');
 assert.equal(get('history').children.length,2);assert.match(get('finding').textContent,/Correções/);
 select('actor','member');assert.equal(get('document').hidden,true);assert.equal(get('history').children.length,0);assert.equal(get('finding').textContent,'');
});
test('isolated review files do not load in the current application or expose commercial actions',()=>{
 for(const path of ['dist/index.html','dist/admin/index.html','dist/shop.js','src/cloud.js']){
  assert.doesNotMatch(fs.readFileSync(path,'utf8'),/private-human-review|neo_review_private/);
 }
 const script=fs.readFileSync(root+'review.js','utf8');
 assert.doesNotMatch(script,/fetch\(|XMLHttpRequest|localStorage|sessionStorage|NeoCloud|payment_url/);
 const sql=fs.readFileSync('release/private-human-review/candidate.sql','utf8');
 assert.doesNotMatch(sql,/neo_private\.shop_|create function public\.|grant execute on/i);
});
