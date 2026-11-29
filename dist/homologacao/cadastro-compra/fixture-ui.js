'use strict';
(function(){
 const host=document.getElementById('fixture');
 if(location.hostname!=='teste.app.neopep.com.br'){host.textContent='Disponível exclusivamente no ambiente NeoPep Teste.';return;}
 const {initial,transition}=window.NeoRegistrationFixture;let state=initial();
 const screens={
 signup:['Cadastro simplificado','Conta fictícia: Cliente de Homologação. Nenhum dado pessoal será enviado ou armazenado.',[['confirm_fixture_account','Simular cadastro e confirmação de e-mail']]],
 product:['Guia de organização de estudos','Produto demonstrativo fictício · R$ 10,00 simulados.',[['add','Adicionar ao carrinho']]],
 cart:['Carrinho','1 guia fictício. Total simulado: R$ 10,00.',[['continue','Continuar'],['back','Voltar']]],
 address:['Dados da compra','Endereço fictício de homologação. Nenhum formulário coleta informações reais.',[['continue','Continuar para pagamento'],['back','Voltar']]],
 payment:['Pagamento simulado','Não é o Mercado Pago. Nenhum valor será cobrado.',[['simulate_payment','Simular envio do pagamento'],['back','Voltar']]],
 pending:['Aguardando confirmação','O convite permanece oculto enquanto o pagamento simulado estiver pendente.',[['fixture_paid','Simular confirmação'],['fixture_failed','Simular falha']]],
 invite:['Você ganhou acesso ao aplicativo NeoPep!','Acompanhe sua evolução, participe da comunidade e acesse materiais exclusivos.',[['start_profile','Começar minha evolução'],['later','Agora não']]],
 orders:['Meus pedidos','Situação do pedido fictício: '+(state.paid?'pago':'não confirmado')+'.',[['start_profile','Completar perfil opcional']]],
 onboarding:['Onboarding completo','Simulação da etapa de perfil e consentimentos. Nenhum dado de saúde é coletado.',[['complete_fixture_profile','Simular conclusão'],['later','Agora não']]],
 done:['Fluxo concluído','Perfil fictício completo. O cadastro foi reaproveitado.',[]]
 };
 function render(){
  host.replaceChildren();
  const [title,description,actions]=screens[state.step];
  const h=document.createElement('h1');h.textContent=title;host.append(h);
  const p=document.createElement('p');p.textContent=state.step==='orders'?'Situação do pedido fictício: '+(state.paid?'pago':'não confirmado')+'.':description;host.append(p);
  const info=document.createElement('p');info.className='status';info.textContent='Conta simulada: '+(state.authenticated?'confirmada':'pendente')+' · Perfil: '+(state.onboarded?'completo':'não concluído');host.append(info);
  for(const [event,label] of [...actions,['reset','Reiniciar simulação']]){
   const b=document.createElement('button');b.type='button';b.className=event==='reset'||event==='back'||event==='later'?'secondary':'primary';b.textContent=label;
   b.addEventListener('click',()=>{state=transition(state,event);render();});host.append(b);
  }
 }
 render();
})();
