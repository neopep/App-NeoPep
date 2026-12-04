# Próximas tarefas

1. Confirmar no Vercel o deployment da remoção do marcador de produção e verificar que o recurso saiu do domínio. O deployment anterior Ready é evidência da publicação, enquanto a entrega do marcador não foi comprovada pelo Codex Cloud. [MEM-20261120-008](HISTORICO-DE-ALTERACOES.md#mem-20261120-008)
2. Ao receber o estudo de 140 etapas, registrar origem, versão e lacunas, revisar exposição de dados e indexar a fonte autorizada. [P-006](../conhecimento/PENDENCIAS.md) · [Acervo](../estudo-original/README.md)
3. Reproduzir e agrupar falhas da suíte com a mesma base e toolchain. Tratar correções e ambientes de teste em entregas próprias. [P-001](../conhecimento/PENDENCIAS.md)
4. Após aprovação, preparar a validação documental em modo informativo e calibrar a associação entre módulos e guias. [P-007](../conhecimento/PENDENCIAS.md) · [Estratégia de validação](../processos/PROTOCOLO-DE-VALIDACAO.md)
5. Seguir o plano de lançamento com evidências de web e infraestrutura autorizada antes das etapas nativas. [Roadmap](../conhecimento/ROADMAP.md)
6. Decidir quando encerrar os Previews e se a visibilidade temporariamente pública pode ser revertida. Antes de voltar ao modo privado, revisar a elegibilidade de publicação direta no Vercel Hobby. [Integrações](../conhecimento/INTEGRACOES.md)
7. Auditar o Supabase em leitura e preparar staging autorizado para MA-03, incluindo ensaio de ativação e reversão. [P-011](../conhecimento/PENDENCIAS.md)
8. Fechar cadastro público no Auth do staging, provisionar as contas fictícias pelo canal administrativo e concluir login, frontend e Edge autenticados. Revisar os achados do Advisor antes da publicação. [MEM-20261120-015](HISTORICO-DE-ALTERACOES.md#mem-20261120-015)
9. Projetar a separação de permissões entre administração de plataforma, moderação de comunidade, atendimento e gestão de agentes. [D-010](DECISOES.md)
10. Concluir o projeto dedicado Vercel, o DNS, a proteção de acesso e o Auth de staging. Só depois validar os disparos de notificações com VAPID e dispositivos fictícios. [MEM-20261120-016](HISTORICO-DE-ALTERACOES.md#mem-20261120-016)
11. Configurar a origem permitida do staging para as Edge Functions, testar com sessões fictícias reais e validar push com VAPID exclusivo antes de habilitar gatilhos ou cron. [MEM-20261120-017](HISTORICO-DE-ALTERACOES.md#mem-20261120-017)
12. Conferir a composição Antes e Depois no Safari e no PWA de um iPhone físico, incluindo os botões empilhados, a posição da marca nas fotos e o compartilhamento e salvamento do JPEG. [MEM-20261121-012](HISTORICO-DE-ALTERACOES.md#mem-20261121-012)

- Campanhas de homologação: validar o painel autenticado, as prévias e o pop-up no iPhone/PWA, Android e desktop. Configurar vínculo confiável de planos para as contas fictícias e ensaiar push com dispositivo isolado antes de habilitar o consumo da fila. [Guia](../conhecimento/CAMPANHAS.md)

- Central de Campanhas: conferir balões na borda e na abertura de campos condicionais no Safari do iPhone e no PWA. Ensaiar escolha manual de destinatário, compartilhamento de arquivo e o aviso de agenda com contas fictícias. Publicar o manual WhatsApp quando houver PDF aprovado.

- NeoPep Connect: validar a aba **Atualizações** no painel autenticado de Teste e cadastrar o rascunho 0.2.3 com os dados do manifesto correspondente ao EXE já enviado. [Procedimento](../conhecimento/NEOPEP-CONNECT.md#cadastro-de-rascunho-de-atualização)

- Issue #21: homologar o leitor PDF com pinça e VoiceOver no Safari e PWA de um iPhone físico e verificar a Biblioteca com sessões autorizada e comum no ambiente de Teste.

## Campanhas Connect AI — MEM-20261204-001

Usar o preflight em leitura e ligar os adaptadores nativos em ambiente
isolado. Testar a prova autenticada, os recibos e as projeções
administrativas e públicas antes de habilitar cada gate. A versão
Windows 0.2.37 continua como referência instalada. A candidata 0.2.38
tem evidência de compilação, com publicação oficial por confirmar.
[Sequência e rollback](../../release/campaign-assisted-schedule/EXECUCAO-02.md)
