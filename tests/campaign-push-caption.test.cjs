const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../dist/sw.js'),'utf8');
function receive(data){
 const handlers={},notices=[];
 const self={registration:{scope:'https://example.com/',showNotification(title,options){notices.push({title,...options});return Promise.resolve();}},addEventListener(name,fn){handlers[name]=fn;}};
 vm.runInNewContext(source,{self,URL});
 handlers.push({data:{json:()=>data},waitUntil(){}});
 return notices[0];
}
test('campaign push displays authored caption and keeps exact campaign destination',()=>{
 const id='00000000-0000-0000-0000-000000000001';
 const n=receive({kind:'campaign',campaign_caption:'🔥 Nova campanha',campaign_id:id});
 assert.equal(n.title,'NeoPep');assert.equal(n.body,'🔥 Nova campanha');assert.equal(n.data.campaignId,id);
});
test('empty caption retains generic campaign push and long emoji caption is bounded',()=>{
 assert.equal(receive({kind:'campaign',campaign_caption:' '}).body,'Confira as novidades no NeoPep.');
 assert.equal(Array.from(receive({kind:'campaign',campaign_caption:'🔥'.repeat(200)}).body).length,160);
});
test('unmarked generic campaign body is not exposed on the lock screen',()=>{
 assert.equal(receive({kind:'campaign',body:'DADO PRIVADO'}).body,'Confira as novidades no NeoPep.');
});
test('other push categories do not acquire campaign text',()=>{
 assert.equal(receive({kind:'community',body:'not a community preview'}).body,'Há uma nova postagem na comunidade.');
 assert.equal(receive({kind:'support',title:'Mensagem',body:'Olá'}).body,'Olá');
});
