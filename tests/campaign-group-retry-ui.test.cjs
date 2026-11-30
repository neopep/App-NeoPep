const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=fs.readFileSync('dist/admin/campaign-central.js','utf8');
const parts=source.slice(source.indexOf(' function groupLine('),source.indexOf(' function canRepublish('));
const create=new Function('env','with(env){'+parts+';return {groupResults,retryConfirmation,batchHistory};}');
const api=create({escape:v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),date:()=>'',waBatchState:()=> 'refused',waLabels:{refused:'Falha'},kindLabels:{text:'Texto'}});
const batch={id:'batch',group_results:[{destination:'conn:group',name:'Grupo',blocked_count:1,states:['refused']}]},pub={id:'pub',batches:[batch]};
const preview={eligible:true,dispatch_allowed:true,fingerprint:'a'.repeat(64),retry_count:1,preserved_delivered_count:2,messages:[{kind:'text',body:'Fixture'}]};
test('reenvio aparece somente para falha local revisável',()=>{assert.match(api.groupResults(batch,pub,true),/data-central="retry_group"/);assert.doesNotMatch(api.groupResults(batch,pub,false),/retry_group/);assert.doesNotMatch(api.groupResults({...batch,retry_of:'original'},pub,true),/retry_group/);assert.doesNotMatch(api.groupResults(batch,{...pub,batches:[batch,{retry_of:'batch',group_results:[{destination:'conn:group'}]}]},true),/retry_group/);});
test('confirmação do reenvio exige composição exata',()=>{assert.match(api.retryConfirmation(preview,'Grupo'),/Fixture/);assert.match(api.retryConfirmation(preview,'Grupo'),/2 entrega/);assert.equal(api.retryConfirmation({...preview,dispatch_allowed:false},'Grupo'),null);assert.equal(api.retryConfirmation({...preview,fingerprint:'x'},'Grupo'),null);assert.equal(api.retryConfirmation({...preview,retry_count:2},'Grupo'),null);});
test('avisos internos e push operacional possuem rota separada',()=>{assert.match(source,/rpc\('admin_notices'/);assert.match(source,/rpc\('admin_notice_read'/);const sw=fs.readFileSync('dist/sw.js','utf8');assert.match(sw,/campaign_admin:/);assert.match(sw,/target==='campaign_admin'/);assert.match(sw,/new URL\('\/admin\/\?admin=campaigns&channel=whatsapp&campaignNotices=1'/);});

test('recuperação de prazo vencido exige prefixo entregue e sufixo em espera',()=>{
 const group={destination:'conn:group',name:'Grupo',states:['accepted','waiting'],delivery_count:1};
 const b={id:'expired',deadline_reached:true,group_results:[group]},p={id:'pub',batches:[b]};
 assert.match(api.groupResults(b,p,true),/Recuperar mensagens pendentes/);
 for(const g of [{...group,delivery_count:0},{...group,states:['waiting']},{...group,states:['accepted','waiting','uncertain']},{...group,states:['accepted','leased','waiting']}])
  assert.doesNotMatch(api.groupResults({...b,group_results:[g]},p,true),/retry_group/);
 assert.doesNotMatch(api.groupResults({...b,deadline_reached:false},p,true),/retry_group/);
 assert.doesNotMatch(api.groupResults(b,p,false),/retry_group/);
 assert.doesNotMatch(api.groupResults(b,{...p,batches:[b,{retry_of:b.id,group_results:[group]}]},true),/retry_group/);
});
