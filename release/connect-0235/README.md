# NeoPep Connect Windows 0.2.35

A base web publicada é `6c063de98b6ee923c5b3422d3edad9cad38a0c59` (Vercel `dpl_2SzBUfisq1AJYkYNL8JBP7M9CmUL`). Somente a árvore Windows e a bridge de `5f835cd919f05b7e58c20b58c6c2c81dcfad20d1` foram selecionadas. A execução 46550720472 compilou a 0.2.34, mas não reteve um artefato. A correspondência por hash com o executável instalado requer seu manifesto ou hash local.

## Auditoria funcional

- 0.2.26 introduziu conversão integral MP4/MOV, H.264/AAC quando há áudio, duração preservada e diagnóstico de conversão. 0.2.28 acrescentou entrada de até 50 MiB e limites do IPC.
- Na 0.2.34, download e IPC ainda admitiam 50 MiB de vídeo e 5 MiB de PDF, mas `claim` e `start` omitiam vídeo nativo e 50 MiB. MOV e MP4 acima de 16 MiB podiam cair no transporte de documentos. A saída agora exige MP4 nativo até 16 MiB após conversão. A capacidade nativa depende das ferramentas verificadas na instalação. PDF conserva o transporte próprio.
- A reconexão, os grupos, os recibos, as legendas, a interface unificada, a bandeja, os álbuns e o atualizador vieram da árvore 0.2.34. A bridge só emite aceitação com identificador de mensagem. Identificador ausente, falha do transporte ou mudança da sessão deixam o resultado incerto. Conversão recusada antes do envio registra `video_conversion`.
- O pacote preserva os perfis isolados e o opt-in. Nenhuma sincronização automática de grupos foi acrescentada.

## Aplicação coordenada

1. Gerar instalador pelo workflow Windows, verificar manifesto, hash e perfil. O artefato de CI é uma candidata sem assinatura para Teste. A distribuição oficial exige assinatura e a cadeia de atualização existente.
2. Aplicar em Teste a candidata SQL correspondente após revisão. Ela adiciona 0.2.35 às sete funções encontradas no banco. Em Produção são oito, incluindo a RPC do despachante legado. As assinaturas e fingerprints constam no SQL. Os scripts falham se o contrato tiver mudado e mantêm as versões anteriores, permissões e filtros.
3. Instalar 0.2.35 em uma máquina de Teste com sessão previamente vinculada e conversor oficial provisionado. Exercitar prévia curta e vídeo completo, MP4 e MOV, fonte de até 50 MiB, legenda e link subsequente, imagem, álbum, PDF, envios imediato e agendado, reconexão, sincronização remota, atualização e tentativa repetida. Usar exclusivamente destinos de homologação.
4. Após aceite e autorização de publicação futura, repetir a conferência de fingerprint em Produção, aplicar seu SQL e distribuir o instalador assinado pelo canal oficial. As publicações canceladas do incidente ficam fora da homologação.
5. Para reverter, suspender a distribuição da 0.2.35 e voltar à candidata anterior assinada pelo procedimento do atualizador. Depois de retirar os trabalhadores 0.2.35, aplicar o rollback SQL do respectivo ambiente. Não reprocessar automaticamente envios com resultado incerto.

## Evidências

- Windows CI [46704333650](https://github.com/neopep/App-NeoPep/actions/runs/46704333650) concluiu a compilação do commit `31ca346868bdc813242dab0d79ad3dc3900fec06`, validou o manifesto e reteve o [artefato de Teste](https://github.com/neopep/App-NeoPep/actions/runs/46704333650/artifacts/15516179244). SHA-256 do ZIP informado pelo GitHub `8f2fd8e01c903f70f8e51347c81142c41f923b40652fde67bee435f3fee85d83`.
- 23 contratos Windows, 22 casos da bridge e conversor e 5 contratos adicionais de álbum e protocolo passaram localmente. Também passaram 15 testes direcionados da janela unificada e dos limites de arquivo. O FFmpeg local converteu um MOV sintético completo com áudio. Os testes de envio usam destinos e recebimentos simulados.
- O inventário SQL foi lido nos dois projetos. Aplicação e reversão repetidas passaram em PostgreSQL descartável com assinaturas e fingerprints de fixtures. Nenhuma migração remota foi executada.
