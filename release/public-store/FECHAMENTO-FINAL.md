# Fechamento NeoPep

A branch parte de Produção `764e6ef`. Teste `2239fe5` é referência de paridade. A consolidação aplica os commits específicos da tarefa #96 e do sandbox protegido sobre essa base. As configurações de Teste, suas credenciais e seu tema continuam no ambiente de Teste.

| Área | Estado do pacote |
| --- | --- |
| JSON privado | Preserva o botão publicado, a seleção do V2, a conferência de integridade, a classificação, o comprovante, o parecer e a prevenção de sobrescrita. Reproduz a exigência de administrador da plataforma no candidato descartável. |
| Complementos | Podem ser recuperados privadamente preço, estoque, nome de pagamento e JPEGs compatíveis cobertos por evidência individual. Promoções, custos, visibilidade e parcelamento ficam para conferência. |
| Vitrine | Preserva a rota independente, busca, categorias, detalhes, galeria verificada, login e onboarding opcional do candidato existente. Os sinalizadores públicos seguem desativados. |
| Financeiro | Preserva Edge ativa e webhook. Reaproveita cache, administração de regras, reserva, expiração, renovação e notificações candidatas. Inclui a Edge de ensaio protegida por origem, projeto, allowlist, origem interna e pedidos autorizados individualmente no sandbox. |
| Limites | Regra geral no pedido efetivo, contrato hospedado de parcelas, entrega push real, paridade de interface servida em Teste e uso com sessão real continuam sujeitos a homologação. |

## Integração e reversão

1. Comparar os SHAs servidos com as bases citadas. Preservar o `dist/config.js` específico de cada ambiente, sessão, cache, identidade visual, URLs, chaves públicas e credenciais. O deploy automático da branch está desativado.
2. Conferir, por metadados e sem copiar dados entre projetos, que Produção possui `20261129014030` e `20261129014226` com quatro RPCs privadas restritas. Em Teste conferir `20261129015001` e as quatro RPCs com execução fechada conforme o registro. Esses IDs são referências de operações remotas, não instruções de reaplicação. Para banco descartável, usar os pré-requisitos documentais e os candidatos de importação e complementos, nessa ordem. Autorizar somente após comparação de ACLs e sessão.
3. Conferir em Teste `20261129021009` antes de considerar os candidatos financeiros. Usar exclusivamente a classificação de fixtures do sandbox nesse destino. Ela não pode coexistir com o contrato público de origem do pedido e não deve ser instalada em Produção. Confirmar cache e cron existentes antes de qualquer intervenção.
4. Para ensaio financeiro, seguir as dependências SQL e a matriz do [pacote #96](../pendencias-campanhas-20261127/CONSOLIDACAO-96.md). Usar o candidato protegido do commit consolidado. Somente o operador autorizado pode preparar contas e itens fictícios. A homologação requer conferir reserva, prazo, retomada idempotente, status persistido, notificação e cotação final no checkout hospedado com o provedor.
5. Publicar primeiro somente a parte estável em Produção com os três sinalizadores desligados. Confirmar cache, recuperação privada e funcionamento da Edge ativa. Depois reaplicar pontualmente a interface em cima do SHA de Teste, preservando configuração e diferenças desse ambiente. As Edge Functions de Produção não precisam de atualização para essa parte. Qualquer troca da Edge de sandbox exige revisão e autorização separadas.
6. Para reverter, restaurar os deployments anteriores de cada ambiente. Desligar flags do laboratório e manter a Edge de pagamento original. Revogar apenas novos grants eventualmente concedidos no ensaio. Preservar rascunhos, auditoria, pedidos, reservas e eventos para conciliação.

Referências operacionais: [#95](https://github.com/neopep/App-NeoPep/issues/95) e [#96](https://github.com/neopep/App-NeoPep/issues/96).

## Incremento de execução

A prévia fictícia funciona em loopback por `/vitrine/?demo=1`, com atalho na administração local. Ela usa um catálogo sintético sem chamadas ao Supabase. A rota informativa autorizada oferece compartilhamento do link de detalhe. A conferência privada informa a distinção entre recuperação e leitura.

Depois de conferir V2 no destino, aplicar apenas `shop-order-installment-inheritance.candidate.sql` no banco isolado para ligar a herança da regra geral ao resolvedor utilizado pelo snapshot. O gate continua fechado por padrão. O adaptador candidato exige que o provedor confirme o máximo total e a faixa sem juros antes de devolver um link. A modalidade com juros do comprador continua sem contrato homologado. Para reverter o incremento, suspender o gate e restaurar a definição anterior de `neo_private.shop_interest_free_effective_v1` do candidato por produto. Preservar snapshots existentes. O checkout de Produção não usa o adaptador candidato.
