(function(){
'use strict';
const get=id=>document.getElementById(id);
const status=get('status');
if(!['localhost','127.0.0.1','[::1]'].includes(location.hostname)||!['http:','https:'].includes(location.protocol)){status.textContent='Prévia restrita ao computador local.';return;}
const labels={principal:'Administrador principal',a:'Revisor A',b:'Revisor B',member:'Membro comum'};
const findings={reviewed:'Revisado',needs_changes:'Correções solicitadas',withdrawn:'Parecer retirado'};
let responsible='',version=1,history=[];
const actor=()=>get('actor').value;
const canReview=()=>['a','b'].includes(actor())&&actor()===responsible;
const canDesignate=()=>actor()==='principal';
const isAdmin=()=>['principal','a','b'].includes(actor());
function render(){
 get('workspace').hidden=false;
 get('designation').hidden=!isAdmin();
 get('reviewer').disabled=!canDesignate();
 get('assign').disabled=!canDesignate();
 get('reviewer').value=responsible;
 get('responsible').textContent=responsible?labels[responsible]:'Nenhum responsável designado';
 get('document').hidden=!isAdmin();
 get('version').textContent='Versão '+version;
 get('change').disabled=!canDesignate();
 get('review').hidden=!canReview();
 get('record').disabled=!canReview();
 const current=history.filter(h=>h.version===version).at(-1);
 get('finding').textContent=isAdmin()?(current?findings[current.finding]:'Aguardando revisão'):'';
 get('history').replaceChildren();
 if(isAdmin())for(const item of history.slice().reverse()){
  const li=document.createElement('li');
  li.textContent='Versão '+item.version+' · '+labels[item.actor]+' · '+findings[item.finding]+' · '+item.opinion;
  get('history').append(li);
 }
}
function clearDraft(){get('opinion').value='';get('decision').value='reviewed';}
get('actor').addEventListener('change',()=>{clearDraft();status.textContent='';render();});
get('assign').addEventListener('click',()=>{if(!canDesignate())return;const next=get('reviewer').value;if(!['','a','b'].includes(next))return;responsible=next;clearDraft();status.textContent='Designação simulada atualizada.';render();});
get('change').addEventListener('click',()=>{if(!canDesignate())return;version++;clearDraft();status.textContent='Nova versão fictícia: parecer anterior preservado no histórico.';render();});
get('review').addEventListener('submit',event=>{event.preventDefault();if(!canReview())return;const finding=get('decision').value,opinion=get('opinion').value.trim();if(!Object.hasOwn(findings,finding)||!opinion||opinion.length>4000){status.textContent='Informe um parecer válido.';return;}history.push({version,actor:actor(),finding,opinion});clearDraft();status.textContent='Parecer registrado apenas nesta simulação.';render();});
render();
})();