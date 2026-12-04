# Checkpoint de conclusão de Campanhas — Codex 2

Base pública revisada: 4abcb7af4430e4f029e3e5334ce3a56ff0f7438b,
candidata biométrica sobre 434d815. Branch integradora
homologacao/connect-ai-campanhas-codex2-20261204. A árvore não foi
declarada equivalente ao último deployment. Comparar o SHA oficial
antes de integrar. O anexo mestre não pôde ser baixado porque o
sandbox esgotou o espaço em disco. A diretriz da conversa foi aplicada.

## Implementado nesta execução

- A lista de dispositivos permanece sem ações quando o RPC está ausente,
  inacessível ou retorna dados inválidos. Se houver resultado incerto,
  atualizar a lista é necessário antes de nova tentativa.
- Fechar o painel invalida sua preparação biométrica. Respostas de uma
  abertura anterior são descartadas mesmo após nova abertura.
- O vínculo mantém duas interações explícitas e o desafio existente
  vinculado à conexão. O adaptador de vínculo deixou de instanciar um
  desafio TOTP que não era utilizado. Os mecanismos de confirmação das
  operações de campanha foram preservados.
- Uma revisão com a mesma publicação repetida é recusada antes de
  armar confirmação. Revisões individuais e coletivas válidas continuam.
- Alterações em dist/admin/admin-connect-ai.js, assisted-schedule-admin.mjs,
  admin/index.html, src/cloud.js e seu bundle gerado dist/cloud.js. Testes
  dirigidos em connect-ai-biometric-device, connect-ai-assisted-ui e
  production-payment-preservation. A branch de mídia permanece separada.

## Integração e pendências

| Área | Contrato e próximo passo |
| --- | --- |
| Biometria da conta | Reutilizar cadastro já homologado. O endpoint existente connect-biometric-pilot recebe action e dados da cerimônia. O navegador usa WebAuthn com verificação do usuário. Conferir sessão, origem, RP ID, propósito e consumo único no servidor. |
| Vínculo | device_begin recebe connection_id e devolve id, connection_id e opções WebAuthn, ou estado already_linked. device_finish recebe id, connection_id, response e devolve recibo linked do mesmo alvo. O backend valida titular, sessão e conexão. |
| Consulta e revogação | neo_campaign_scheduling_devices_v1 recebe p_phase=list ou revoke e p_data={connection_id,id?}, com id obrigatório em revoke. list devolve state=ok, current_linked, original_current e devices com id, current, active e revoked_at. Aplicar somente o contrato autenticado. |
| Assistido, revisão e recibos | neo_campaign_assisted_native_v1 e wrappers nativos permanecem. Para dispensar cópia de IDs, fornecer listagem paginada autorizada por sessão e concessão, com título, estado, expiração e identificador opaco. O servidor deve revalidar o alvo na revisão. Nenhuma RPC nova foi criada. |
| Autonomia, gerenciamento e recorrência | Exigem schemas privados revisados para limites, revisão, arm, autorização, consumo único e recibos. Não ativar a partir de fixtures ou simples presença de UI. Preservar as capacidades atuais. |
| Paridade, mídias e cópia | Reusar 1c9e182df729b510b3f8b317997d9303ddbc0955 e a branch de mídia. Conferir o overlay na versão publicada antes de integrar. Pendentes o envelope real de álbum, payload rico, transferência e duplicação nativa entre canais. |
| Windows e reconexão | Frente separada. Manter instalador aprovado e sessão existente. Homologar em máquina isolada com logs sanitizados, sem despacho. Nenhuma mudança foi feita no Windows. |

## Testes e publicação

Build e check locais aprovados. Os 19 testes dirigidos cobrem piloto,
vínculo, revisão, indisponibilidade do RPC e proteção do SDK. Mocks não
comprovam autenticação física no iPhone ou autorização do backend.
Faltam homologação autenticada em Safari/iPhone, PWA e Desktop, incluindo
sessões distintas, revogação e resposta perdida.

Confirmar a base publicada e aplicar somente o delta. Homologar primeiro
o cadastro existente e o vínculo no backend isolado. Depois validar
assistido, listagem de propostas, autonomia, gerenciamento e mídias.
Preservar versões e gates aprovados. Publicação coordenada por responsável
autorizado após os testes. Para rollback, reverter este delta de interface
e servir os assets com a versão correspondente. Preservar fatores,
vínculos, registros de consumo, recibos, objetos e a sessão Windows.
O risco principal é incompatibilidade de forma de resposta ou estado
obsoleto quando tablet/PWA reaproveita uma tela anterior.

## PROMPT DE CONTINUAÇÃO PARA O CODEX 1

Use o HEAD remoto da branch integradora e confronte com o SHA publicado.
Mantenha o contrato Face ID existente e valide o vínculo e a revogação
com duas sessões da mesma conta e um titular diferente. Teste suspensão,
fechamento, retorno, replay e perda de recibo. Forneça as formas reais de
listagem de propostas e recibos, e os schemas de autonomia, gerenciamento
e recorrência para integrar a UI sem inventar endpoints. Faça integração
seletiva da mídia e homologação do Windows em separado. Não reimplemente
o cadastro nem os adaptadores de mídia já entregues. Preserve confirmação
forte e registre evidência antes de qualquer publicação ou despacho.

### Evidências complementares

A suíte integral iniciada durante a implementação terminou com 770/770.
O commit c3b6e100526251eb839234da27671fa794ed6ea2 contém o delta de
interface e as verificações dirigidas finais passaram 19/19.
O ensaio Chromium das configurações de segurança passou em desktop
e nos perfis emulados iPhone 13 e Pixel 7 após atualização da fixture
de indisponibilidade do RPC biométrico. Não comprova Face ID físico.
