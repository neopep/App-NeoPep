# Sincronização integral das parcelas

Base publicada verificada: `52b5c4b`. A fila oficial contém R$ 645,00. O cache correspondente foi observado em 29/11 às 18:12 no horário de São Paulo. A revisão verificou o limite de seis nas rotinas instaladas, inclusive no SQL que marcava o atendimento de um lote como sucesso.

## Contrato incremental

- O conjunto de valores é fixado no início de cada ciclo. Ele deduplica os preços de produtos ativos em estoque, as promoções automáticas aplicáveis a uma unidade calculadas pelo planejador atual e os valores da fila observados nos últimos sete dias. A leitura autenticada mantém a fila de promoções individualizadas, usando o preço calculado pelo catálogo autorizado.
- Cada reserva contém até 20 valores. A execução compartilha a trava com as consultas sob demanda e usa uma requisição por vez. O orçamento de 75 segundos evita iniciar um par de consultas de bandeira nos últimos 16 segundos; o cron retoma o restante. Cotações concluídas são persistidas e não consultadas novamente no ciclo. Se a API não devolver condições válidas, o valor fica pendente. Valores novos após o início entram no próximo ciclo ou na consulta normal sob demanda.
- O cron ativo de cinco minutos preserva a frequência de início registrada nas configurações. O trabalho já iniciado, inclusive manual com sincronização automática desligada, continua nos próximos ticks elegíveis. O resguardo manual de 30 minutos e o `Retry-After` após HTTP 429 adiam a execução sem exigir outro clique. Uma resposta parcial não apaga o cache ainda válido e a última sincronização completa só avança quando todos os valores foram atualizados.
- O painel mostra a contagem confirmada e a retomada prevista. As verificações de credenciais, ambiente, permissões e nonce existentes são mantidas.

## Publicação e reversão

1. Confirmar o projeto oficial, o SHA ativo, o cron e as versões instaladas de `shop-installment-admin` e `shop-installment-scheduled`. Guardar os bundles ativos, o deploy anterior e as definições de `public.neo_shop_installment_worker_v1(text,jsonb)`, `public.neo_shop_installments_v1(text,jsonb)` e `neo_private.installment_job_schedule_v1()`.
2. Verificar que nenhuma reserva de parcelas está ativa. Preparar a publicação coordenada dos dois workers e da migração `release/financeiro-01/20261130011000_shop_installment_batches.sql`. Aplicar a migração transacional, que aborta se detectar divergência nos pontos verificados da instalação. Publicar os dois workers no mesmo intervalo operacional. Durante a troca, a rota antiga de produção registra o ciclo para a versão nova do agendador. Publicar a candidata web após os contratos de status e processamento responderem.
3. Disparar uma única sincronização administrativa e observar o total e a contagem. Conferir o novo `observed_at` e as opções retornadas para R$ 645,00, o término do ciclo e a preservação de outras rotinas. Usar somente as consultas de cotação; nenhuma cobrança é necessária.
4. Para reverter, restaurar o deploy anterior e os bundles e funções guardados. Manter colunas aditivas, dados e cache durante a reversão. Antes de restaurar, aguardar o fim da reserva ou seu prazo de expiração, evitando uma conclusão concorrente com a reversão.

O entrypoint e o módulo de relatórios do agendador foram alinhados ao conteúdo extraído da versão instalada, preservando as operações já existentes. Somente os endpoints Edge administrativo e agendado fazem parte desta publicação. O checkout, webhook e `shop-integrations` ficam fora do deploy.

A leitura autorizada confirmou a fila e as definições, mas a função privada de cálculo de desconto não é executável pela função de banco usada no diagnóstico somente leitura. A composição de preços foi exercitada com fixtures em PostgreSQL isolado. Nenhuma migração ou deploy foi aplicado.
