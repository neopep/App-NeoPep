# Próximo gate: ativação de JSON e pareceres

Produção publicada em 81de522, central de consulta validada pelo administrador. Retenção instalada em 20261128232456 e desativada. Em 28/11 o administrador confirmou ter feito backup manual atualizado; o painel mostrou plano Free sem backups programados. Não foi inspecionado o arquivo do backup e não há comprovação de restauração isolada. Não registrar referência de aprovação nem de restauração por presunção.

## Preparado
- json-opinion-activation-candidate.sql: operação atômica, exige referências de política aprovada e procedimento de backup/restauração, responsável válido, proteções de sessão, RLS e ausência de permissões fora do escopo. Somente três RPCs públicas e três funções auxiliares recebem EXECUTE para authenticated. Os controles de autorização já instalados permanecem. Não ativa PDF, expurgo, catálogo ou pagamentos.
- json-opinion-suspend.sql: revoga exatamente as permissões da etapa sem excluir registros nem alterar designação.
- tests/fixtures/private-review-json-opinion.sql: CI usa o candidato exato, verifica rejeição sem aprovação, ativa com referências fictícias somente no banco descartável, exercita o fluxo e suspende preservando registros, antes de rollback. Resultado da nova execução ainda pendente.

## Antes da ativação real
1. Aprovar os prazos propostos de 90/365 dias, finalidade, responsáveis e procedimento para solicitações de exclusão.
2. Restaurar o backup manual em banco local/isolado compatível com PostgreSQL 17, nunca sobre Produção ou Teste. Identificar o formato primeiro (SQL texto ou arquivo pg_restore). Conferir tabelas, funções, permissões, contagens e integridade de arquivos externos; documentar limitações de componentes gerenciados Supabase. Não compartilhar senhas, chaves, arquivos reais ou dados de clientes com o CI.
3. Definir registro protegido de exclusões fora do banco restaurado e validar procedimento de reaplicação de exclusões após recuperação. Registrar evidências reais e referências de aprovação pelo operador autorizado. A presença de UUIDs no SQL não comprova os controles por si só.
4. Confirmar CI, preparar interface de encaminhamento JSON/parecer sobre a central publicada e verificar versão/ambiente antes de aplicar o candidato. Validar com sessão real e dados fictícios. Arquivamento PDF e exclusão automática continuam desativados.

Nenhuma nova migração, liberação de permissão, gravação real ou implantação nesta etapa. Não alterar ambiente Teste, loja, pagamentos, catálogo ou Connect AI.
