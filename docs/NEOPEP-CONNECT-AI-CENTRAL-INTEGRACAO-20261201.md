# NeoPep Connect AI — integração da Central em 01/12/2026

Base `bf0c315e122db79bc117fc77e0768265c988c857`. Referências de código fornecidas para Produção `6c063de98b6ee923c5b3422d3edad9cad38a0c59` e Teste `08b17eadd564bd138bed79e3640a36a062f7be01`. Os objetos Git foram conferidos. O deployment ativo de cada ambiente não foi confirmado pela API.

| Pacote | Commit | Estado |
| --- | --- | --- |
| A | dca29ea0 | `get_app_campaign_report` usa uma RPC agregada exclusiva com verificação de administrador, proprietário e emissor do ambiente. O catálogo público da ferramenta conserva o contrato existente. A RPC ainda requer instalação. |
| B | fb81272c | Candidato local para ordenar e editar textos, preservar mídia e IDs e validar álbuns e marcadores nativos. Persistência e prévia integrada continuam pendentes. |
| C | 937a8160 | Revisão local de referências a partir de resolvedor autorizado. Falta integrar resolvedores nativos, galerias comerciais e revalidação de ofertas nos fluxos de escrita. |
| E | fb6a0805 | Revisão local de público e janela com contagem e sem identificadores no resultado. Faltam edição persistida, texto de push e verificação do comportamento por ambiente. |
| F | 0000f4b4 | Proposta e verificação local de recibo vinculado a conteúdo, revisão, destinos, ambiente e horários. Faltam armazenamento e consumo transacional do recibo, cronogramas recorrentes e ações operacionais nativas. |

## Operação

Uma campanha agrupa publicações. A ordem dos blocos e suas legendas pertence à publicação. A legenda geral pode ser mensagem própria ou ser anexada à primeira ou última imagem segundo o marcador gravado pelo editor. Álbuns usam 2–4 imagens e os destinos WhatsApp continuam limitados a 30. A prévia de uma proposta identifica horário em America/Sao_Paulo. A revisão local e o fingerprint ainda precisam de vínculo com o registro oficial de autorização e com o agendador. Resultado incerto requer diagnóstico no histórico antes de qualquer tentativa.

Produção agrega audiência elegível, visualizações, cliques e resultados de processamento push conforme as fontes nativas. Teste usa os lotes restritos e exibe visualizações sem atribuir cliques ou estado push quando a fonte não oferece essas métricas. Nenhuma linha individual é retornada pela nova RPC.

## SQL candidato

Aplicar apenas a variante do ambiente correspondente em `release/connect-ai/central-20261201`. Antes da instalação conferir o issuer, dependências nativas e ACL. Depois, verificar usuário comum, administrador de outro proprietário e administrador dono, com campanha e publicação de fixture e dados agregados conhecidos. Para reverter o release do leitor, restaurar primeiro o consumidor anterior, depois remover a função com `app-summary.rollback.sql`.

## Validação e sequência pendente

- Testes direcionados do leitor, status e relatório: 29 aprovados. Cinco testes novos dos candidatos B/C/E/F aprovados.
- PGlite isolado com esquema mínimo simulado: as duas variantes do SQL foram instaladas, rejeitaram emissor ausente, retornaram o agregado para o emissor autorizado e foram revertidas. Faltam ensaios com histórico de fixtures representativas, isolamento de proprietário e validação nos esquemas completos.
- Suíte completa: 70 aprovados e 11 falhas de carregamento. A instalação das dependências bloqueou em divergências de integridade dos tarballs do proxy npm. Reexecutar com as dependências travadas disponíveis.
- Integrar B/C/E/F aos contratos nativos e ao catálogo MCP somente após verificar revisões concorrentes, permissões, idempotência, recorrência, cancelamento, falhas parciais e resultados incertos. O pacote D precisa comprovar a transferência e autorização de ativos privados antes de habilitar seleção de nova mídia privada.
- Este trabalho não acionou deploy, SQL remoto, gates, Windows ou disparos reais.

## Segunda execução

Partida em `4b41a47de6dd20f7b585ec0b1a6a21f5fc3bc99d`, sem integrar a frente D. Esta revisão liga a composição ao `update_publications` existente. O writer Teste exige concessão de rascunhos, valida a identidade, carrega a versão nativa e grava com a revisão e o request ID. Composição permite ordenar, remover e editar blocos textuais. Referências de Loja e Biblioteca são resolvidas no catálogo nativo por sessão e identidade, e gravadas como referência simples. A revisão App permite ajustar opções do pop-up mantendo público e push existentes, desde que seja um rascunho de pop-up sem push. O novo `review_publication_schedule` lê a publicação e o catálogo de grupos autorizados e devolve uma proposta sem gravar no agendador.

A etiqueta de ambiente da proposta agora é `test`. O ensaio comparativo usa trecho do editor publicado em `6c063de`, com casos de legenda separada, legendas duplicadas, limite combinado, espaços e links de produtos. O ensaio PGlite da RPC agregada executa a variante Teste com dados fictícios e verifica proprietário distinto, publicação fora da campanha, emissor incorreto e rollback. Esta execução não validou os esquemas completos.

`npm ci --cache /tmp/neopep-connect-mcp-npm --ignore-scripts` recuperou as dependências travadas com verificação de integridade. A suíte completa MCP passou com 95 testes e `npm run check` passou. Os gates e contratos SQL candidatos permanecem como estavam. Para reversão de código, reverter o commit desta execução. Para a RPC A, continua disponível `app-summary.rollback.sql`.

Pendências: criação de galerias comerciais e resolução da Comunidade no mesmo fluxo de escrita ainda exigem contrato com o controle de compartilhamento nativo; confirmação transacional, recorrência, cancelamento e publicação ainda precisam de integração com as ações nativas. O fingerprint de leitura não autoriza essas operações. Ferramentas de escrita permanecem condicionadas ao gate existente; nenhum ambiente publicado foi alterado.
