const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const src=fs.readFileSync('dist/admin/admin.js','utf8');
const start=src.indexOf('function installmentProgress('),end=src.indexOf('function mountAdminInstallments(',start);
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const render=new Function('esc',src.slice(start,end)+'return adminInstallmentPanel')(esc);
const data={environment:'test',configured:true,show_enabled:true,auto_enabled:false,frequency_hours:24,last_result:'success',quotes:[{amount_cents:99700,expires_at:new Date(Date.now()+60000).toISOString(),rows:[{method:'visa',installments:6,installment_cents:18000,total_cents:108000,buyer_rate:8.32}]}]};
test('payment settings mount the existing controls in collapsed sections',()=>{
 const view=src.slice(src.indexOf('function shopPaymentSettingsView()'),src.indexOf('// Admin installment panel'));
 const renderSettings=new Function('paymentConfig','paymentPanel','setTimeout','mountAdminInstallments','mountGeneralInstallmentConfig','mountObservedFees','mountSellerTariffs',view+'return shopPaymentSettingsView()');
 const html=renderSettings({},()=>'<form id="adminPaymentForm"></form>',()=>{});
 for(const host of ['payment','installment-host','installment-general','observed-fees','seller-tariffs'])assert.match(html,new RegExp('data-admin-'+host));
 assert.equal(html.match(/<details><summary>/g).length,5);
 assert.match(html,/id="adminPaymentForm"/);
});
test('admin settings contain exact amount panel and opt-in quote controls',()=>{assert.match(src,/setTimeout\(mountAdminInstallments,0\)/);const html=render(data,false,false,'');assert.match(html,/Sincronizar agora/);assert.match(html,/997,00/);assert.match(html,/Visa/);assert.match(html,/1.080,00/);const prod=render({...data,environment:'production',show_enabled:false},true,false,'');assert.doesNotMatch(prod,/data-admin-installment-verify/);assert.match(prod,/name="auto" >/);assert.match(prod,/name="show" >/);assert.match(render({...data,configured:true},true,true,''),/name="auto" disabled/);assert.match(render({...data,configured:false},false,false,''),/data-admin-installment-sync disabled/);});
test('expired values, escaped messages, account and project fences',()=>{const html=render({...data,quotes:[{...data.quotes[0],expires_at:'2000-01-01'}]},false,false,'<script>');assert.doesNotMatch(html,/997,00/);assert.match(html,/&lt;script&gt;/);assert.match(src,/host\.isConnected&&generation===gen&&authorized/);assert.match(src,/status\?\.environment!==environment/);});
test('painel mostra progresso persistido e mantém botão bloqueado enquanto houver pendências',()=>{
 const active=render({...data,cycle_total:20,cycle_updated:14,cycle_pending:6,cycle_due:new Date(Date.now()+60000).toISOString()},true,false,'');
 assert.match(active,/14\/20 valores atualizados/);
 assert.match(active,/Retomada automática/);
 assert.match(active,/data-admin-installment-sync disabled/);
 const completed=render({...data,cycle_total:20,cycle_updated:20,cycle_pending:0},true,false,'');
 assert.match(completed,/20\/20 valores atualizados/);
 assert.doesNotMatch(completed,/data-admin-installment-sync disabled/);
});
