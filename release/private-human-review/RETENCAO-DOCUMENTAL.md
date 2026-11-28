# Retenção documental privada — proposta pendente de aprovação

## Escopo e prazos propostos

- Somente documentos administrativos da central de revisão privada. Não usar para prontuários, registros de saúde, dados de clientes ou outros materiais pessoais desnecessários.
- Pendências e pedidos de alteração: 90 dias após última atividade documental.
- Revisões concluídas ou retiradas: 365 dias após última atividade documental.
- Uma nova versão sem parecer volta ao estado pendente. Nova atividade relevante renova o cálculo.
- Preservação por obrigação legal, disputa ou investigação suspende a eliminação; registrar referência, revisar periodicamente e retirar a suspensão apenas mediante autorização documentada.
- Prazos são proposta operacional, não exigência legal. O controlador precisa confirmar finalidade, base legal, prazos aplicáveis e procedimento para direitos de titulares. Solicitações legítimas de exclusão antecipada precisam de análise própria; este candidato não oferece atalho para esse caso.
- Referência: LGPD, arts. 6, 15, 16 e 18, https://planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm.

## Implementação candidata

retention-candidate.sql adiciona data de criação, configuração privada desativada por padrão, suspensão de eliminação, inventário de elegibilidade e registro mínimo de eliminação. Não possui RPC pública, scheduler, grant a cliente ou service_role. A execução de eliminação é exclusivamente manual por operador de banco autorizado, com versão/hash atuais, prazo cumprido, referência de autorização individual e referência de registro externo de restauração. Nenhuma referência UUID comprova sozinha a existência da autorização. As operações de administração de retenção devem respeitar a ordem de locks privados 642917127 e 642917128, sem alterar permissões da plataforma. A eliminação proposta remove os bytes, o comprovante JSON, título e os pareceres textuais da base ativa; preserva somente identificador técnico, contagens, data e referências de auditoria. O histórico de designação é independente. O registro mínimo ainda pode ser dado pessoal por associação e deve ter acesso restrito, finalidade e prazo próprios; propõe-se revisão após 365 dias, sem eliminação automática enquanto os requisitos de auditoria e backups não forem validados.

## Backups e restauração

- Conferir a janela real de backup/PITR do projeto e inventariar cópias manuais e exportações. O conector disponível não confirma a configuração efetiva de backup.
- A exclusão do banco ativo não implica exclusão imediata das cópias existentes. Não apagar backups gerais ou modificar o plano para excluir um documento.
- Registrar previamente cada exclusão aprovada em um registro durável, protegido e fora do banco sujeito à restauração, sem copiar o conteúdo removido. Confirmar a execução e manter o registro pelo período necessário para impedir reintrodução por qualquer backup ainda disponível.
- Restaurar primeiro em ambiente isolado. Confrontar o registro de exclusões, reaplicar as exclusões autorizadas e verificar ausência dos conteúdos antes de reabrir acesso. Definir responsável, controlar cópias e testar essa rotina com dados fictícios.
- Fonte: https://supabase.com/docs/guides/platform/backups.
- Registro externo, prazo efetivo dos backups, eliminação antecipada por direitos de titulares e homologação da restauração permanecem pendentes. Não ativar retenção ou gravação real até aprovação e verificação dos controles.

## Validação e rollback

Produção tinha zero documentos, zero pareceres, um responsável e um histórico de designação na conferência de 28/11. Não foi aplicada migração. O teste PGlite usa registros exclusivamente fictícios e verifica configuração desligada, prazos, suspensão, versão/hash, grants e atomicidade. A execução ainda depende do CI. A reversão estrutural só é admissível sem documentos e sem registros de eliminação; depois de uma eliminação real, rollback não recupera o conteúdo apagado. Nenhum efeito na loja interna, catálogo, pagamentos, Teste ou Connect AI.
