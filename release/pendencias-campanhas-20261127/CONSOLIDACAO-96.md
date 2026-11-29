# Consolidação financeira #96

Base de Produção `76e7e976`. Referência de Teste `9324258` e regra geral recuperada de `8210bf1`. O pacote conserva a Edge publicada, webhooks, Connect AI e importação privada. As chaves web de vitrine, checkout comercial e laboratório permanecem desligadas.

| Contrato | Compatibilidade e validação |
| --- | --- |
| Cache e rotina automática | Reusar os contratos e o agendamento existentes. O diagnóstico da tarefa registra 24 horas nos dois ambientes. Confirmar objetos e definições antes de aplicar candidatos. |
| Regras por produto e gerais | O candidato V2 acrescenta o máximo total à regra configurada. A herança é visível no contrato administrativo. A regra geral é preparatória. A aplicação efetiva da nova regra geral no pedido ainda depende de homologação e integração à política certificada. |
| Condição sem juros | Só liberar o link condicionado quando a resposta do provedor confirmar a política pedida. O candidato atual certifica o formato de faixa com máximo igual ao limite sem juros. Máximos diferentes e juros do comprador continuam sujeitos à homologação do contrato hospedado. |
| Renovação e expiração | Reutilizar snapshot, claim V60 e chave persistida. A renovação requer verificação do estado anterior e nova reserva conforme as regras existentes. A Edge candidata aceita apenas o modo test e pedidos internos. |
| Notificações | Reutilizar a fila e as rotinas candidatas. Homologar preferências, expiração, deduplicação e entrega push isolada. |
| Cotações | Preservar as cotações exatas e a tarifa do vendedor separada. Sem correspondência de cartão e emissor, tratar a cotação como indicativa. |

## Aplicação coordenada

1. Comparar catálogo de funções, tabelas, ACLs e cron do destino com os scripts versionados. Reutilizar objetos equivalentes já instalados. Preservar os dados e a configuração da conta do provedor.
2. Para um banco descartável, seguir as dependências dos arquivos existentes. Preparar cache e agenda, tarifas, reserva de 60 minutos e idempotência antes do candidato de renovação. Aplicar parcelamento de produto, depois `shop-installment-general-v2.candidate.sql`. Preparar notificações após confirmar os contratos da fila e do dispatcher. Em Teste, conferir a classificação isolada de fixtures registrada como 20261129021009; preservar o isolamento do contrato de Produção. O papel de serviço precisa executar `neo_shop_commercial_payment_route(uuid,uuid)`.
3. Na instância sandbox autorizada, portar `mercadopago-create.candidate.ts` para a Edge existente somente depois de conferir o diff com a versão efetiva. Reusar `installment-policy.ts` e `renewal.ts`. A versão candidata requer `SHOP_FINANCIAL_SANDBOX_ENABLED=true` e modo `test`. Definir `financialSandboxEnabled: true` somente na cópia isolada.
4. Homologar com bens fictícios e conta sandbox autorizada. Conferir valor final com frete, descontos e cupom, parcelas e total centavo a centavo, carrinho misto, vencimento, estoque, retomada repetida e assinatura do webhook existente. Conferir envio único e preferências das notificações. Não copiar credenciais.
5. A publicação exige revisão da paridade e ensaio real do checkout hospedado. A configuração web versionada e a Edge ativa preservam o comportamento anterior. A candidata sandbox não é uma substituição direta para a Edge de Produção.

## Reversão

Desligar o laboratório web e restaurar a Edge anterior no ambiente em que a candidata foi instalada. Suspender apenas as rotinas novas de notificação que tenham sido habilitadas. Preservar snapshots, pedidos, eventos e chaves já gravados para conciliação. As rotinas de cotação preexistentes seguem com a sua configuração original.
