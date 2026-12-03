# Agendamento App em lote

O SQL candidato `app-schedule-batch-core.production.candidate.sql`
contém a rotina interna atômica. Ela não é executável pelos papéis
`anon`, `authenticated` ou `service_role`. A rotina reaproveita
`neo_campaign_central_v1('app_schedule', ...)`, inclusive a verificação
de revisão, e exige que cada recibo corresponda ao request ID.
Recebe UUID da campanha e um array de 2 a 30 itens, com UUIDs únicos
de publicação e solicitação, revisão e horário local. O processamento
usa ordem estável por UUID da publicação. Se qualquer item falhar,
todas as chamadas são revertidas.

O RPC de integração ainda precisa criar uma única proposta, com
fingerprint da campanha, revisões, públicos, conteúdos, horários e IDs
de solicitação persistidos. Deve fixar o titular e a sessão, conferir
gates e TOTP recente, bloquear a proposta para atualização, revalidar
o snapshot, consumir a aprovação e chamar a rotina no mesmo
commit. A confirmação repetida deve devolver o recibo persistido pelo
RPC, sem reaplicar a operação. O SQL atual não expõe uma rota de
aprovação nem concede acesso ao MCP.

O ensaio em PostgreSQL embutido usa uma Central sintética e valida
rollback na falha da segunda revisão, duplicatas, ordenação, repetição
de request IDs e ausência de grant. Executar a homologação com a
Central nativa antes de integrar a rota de aprovação. O rollback
remove somente a rotina interna.
