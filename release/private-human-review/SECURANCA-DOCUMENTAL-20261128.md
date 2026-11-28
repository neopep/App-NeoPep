# 28/11/2026 — proteção documental (candidata, sem ativação)

## Estado confirmado
- Produção: commit publicado 4eed9e166b2e3ce26256d29151bb293b61362d8f, deployment dpl_fze9RagDJuR2kmX4TRqtdzQYVGDZ.
- Designação efetiva verificada: 1 responsável, 1 histórico e associação administrativa válida. Consultas reais HTTP 200.
- Seis tabelas privadas com RLS, sem leitura ou inserção direta por authenticated. Zero documentos na auditoria.
- Cinco RPCs de conteúdo e a designação legada permanecem sem execução por anon/authenticated/service_role. Não houve migração ou alteração de permissões nesta etapa.

## Candidato
document-session-guard-candidate.sql usa as definições reais de Produção para reforçar as cinco operações de conteúdo e record_finding. Bloqueia sessão ausente, inválida, expirada ou de outra conta. Exige associação administrativa atual com locks nas linhas de sessão e associação, e valida associação do responsável também no envio JSON. Mantém o lock privado da designação e o controle de capacidade; não pressupõe lock cooperativo das operações administrativas gerais. As consultas de conteúdo passam a VOLATILE para permitir locks. Os grants permanecem fechados. Nenhum ajuste na loja, no catálogo, nas credenciais ou em pagamento.

## Validação e reversão
Teste em PostgreSQL descartável preparado em tests/private-review-session-guard.test.cjs, com identidades e JSON sintéticos. A execução do CI ainda precisa ser confirmada. document-session-guard-rollback.sql guarda as oito definições anteriores verificadas e revoga os grants de conteúdo antes de restaurá-las. A designação existente não é alterada por nenhum dos arquivos. Não executar o rollback se o candidato não tiver sido instalado.

## Condições anteriores à ativação
1. Confirmar CI e testar revogação concorrente com conexões independentes (inclusive remoção de sessão e de associação administrativa), ordem de locks, timeout e integridade. O teste descartável preparado não comprova concorrência real.
2. Definir retenção e exclusão de documentos e comprovantes, inclusive tratamento dos backups; exclusão de contas atualmente nulifica referências históricas e não apaga conteúdo. Não registrar documentos reais antes da definição.
3. Para PDFs, assinatura inicial e SHA-256 não equivalem a validação de segurança; exigir análise de estrutura e tratamento seguro de conteúdo ativo, anexos, criptografia e arquivos malformados. Preservar limite de 2 MiB e validação no servidor. Manter PDF bloqueado até homologação.
4. Homologar primeiro JSON com materiais educacionais fictícios e parecer humano, sem catálogo ou vitrine. O hash do JSON integral é declarado pelo navegador; apenas a projeção é verificada no servidor.
5. Integrar interface pontualmente sobre a versão publicada, com teste de sessão real e rollback; não alterar gates financeiros ou disponibilizar comercialmente materiais não verificados.

Nenhuma implantação Vercel adicional foi criada. Teste e branches financeiras preservados.
