# Limite de espera das parcelas da Loja

Base ativa verificada: `51f6995`. A inspeção somente leitura encontrou cinco preços-base ativos com cache válido e 14 valores na fila, todos com cache válido no momento da consulta. O cache tinha 14 valores com parcelas com juros e um com parcelas sem juros. Sem o identificador do produto, o travamento relatado não foi atribuído a um preço específico.

O frontend limita a leitura do cache a 6,5 segundos e a consulta sob demanda a 32 segundos. A chamada de leitura do SDK também tem cancelamento em 6 segundos. O indicador é exibido somente durante a consulta ativa. Em caso de falha, a interface conserva cotações ainda válidas e orienta a consultar o parcelamento no Mercado Pago quando não houver opção aplicável. A fila respeita o intervalo de cinco minutos por preço já usado no servidor. A atualização periódica passa ao próximo preço elegível quando o anterior está em espera. O cron e a fila persistida continuam responsáveis pela atualização automática das cotações.

Não há migração nem alteração da integração de pagamento. Para homologar, use um produto fictício com cotação disponível e simule falha ou latência na leitura de parcelas. Verifique o fim do indicador, a cotação do próximo produto e a escolha mantida quando o valor voltar a ter cotação válida.
