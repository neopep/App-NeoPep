# Consolidação isolada da revisão documental
Base: a998affd1448859613e2309e9dede331e5eab830 (backup privado atual). Origem do módulo: 086e0b6995d3a08661f765fc45e7c2db251a4d16.
QA da origem: 46189093261, 663 aprovados, 0 falhas, 1 ignorado na suíte principal.
Apenas o cartão administrativo, adaptador específico, candidatos SQL, função Edge não implantada e testes/documentação da revisão foram transportados. Nenhuma alteração em arquivos de loja, checkout, funções Mercado Pago, Connect AI, catálogo, backup, aplicativo principal ou service worker. Não transporta a vitrine pública experimental, migração de contas comerciais ou demais mudanças da branch divergente.
Deploy automático desabilitado. QA sem credenciais de produção. Não executar os SQL em ambiente real antes de validar retenção, quotas, permissões, transporte, sessão e autorização. O módulo registra parecer documental privado, não concede direito de comercialização e não libera catálogo, pagamentos ou entrega.

## Proteções adicionais
Candidato ajustado para não bloquear exclusão de contas: designação é removida ao excluir o responsável, identificadores de autor excluído ficam nulos no histórico. Limites conservadores: 100 documentos, 500 versões e 100 MiB somados, além de 2 MiB por arquivo; bloqueio transacional evita ultrapassagem por upload concorrente. Limites propostos para homologação, não configuração de Produção. Pareceres privados não conferem autorização comercial. Retenção e eliminação de conteúdo documental ainda exigem política própria antes de uso com dados reais.
