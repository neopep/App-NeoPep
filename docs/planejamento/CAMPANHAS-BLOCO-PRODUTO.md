# Campanhas — bloco de produto

## Auditoria e escopo

Os HEADs remotos conferidos foram produção `797dbc79330d363ca75df400521b72b4cafffd6f`, teste `334693bff87cbe211619a7ef062e4694a4cd1616` e experimento visual `f54521253ea8a629573e14553c2baa43d8513e6e`. A branch `fix/campanhas-bloco-produto` partiu de Teste. A branch visual ficou fora do diff.

O seletor legado consultava referências comerciais, e o editor consultava apenas a primeira foto para visualizar o produto. No caminho do selo, `chooseProductOffer()` podia criar uma cópia JPEG e um link como blocos distintos. O editor já oferece miniaturas privadas, JPEG por canvas, IndexedDB por conta e editor, rascunhos locais e modais de ampliação. Esses recursos foram reutilizados no novo caminho. O editor legado foi mantido para instalações sem a RPC candidata e para rascunhos antigos.

A conexão de leitura com o Supabase de Teste recebeu 403 do proxy. Nenhum contrato remoto, política por produto ou transporte instalado foi considerado confirmado. O [preflight](../../release/campanhas-bloco-produto/preflight.sql) consulta tabelas, permissões e fingerprints dos contratos, sem consultar produtos ou dados operacionais.

## Implementado para revisão

- `neo_campaign_product_draft_v1(text,jsonb)` é uma RPC candidata aditiva para administradores. Lista públicos, restritos, ocultos por lista vazia, inativos e sem estoque. Exclui itens removidos. Usa o predicado privado de fotos já existente e devolve caminhos, sem assinar ou publicar arquivos. O preço promocional aparece somente quando os contratos comercial e público concordam em preço, preço original e validade. A consulta não substitui o cálculo oficial nem altera o checkout. Divergências, inclusive de promoção por unidade, ocultam a oferta antes de sua apresentação.
- `product_draft` v1 mantém referência, legenda, seleção e ordem em um único bloco local. A composição suporta fotos originais e JPEGs da campanha. É possível remover uma foto ou todas, reordenar, ampliar, restaurar, atualizar dados da fonte, duplicar o bloco ou preparar uma cópia com selo proporcional de uma oferta concordante. A busca carrega miniaturas existentes, com download do original apenas para ações explícitas. As URLs assinadas são transitórias e ficam fora dos rascunhos.
- O salvamento, fechamento e reabertura locais usam o contrato existente da conta e do editor. A nova composição funciona na prévia do App e do WhatsApp no editor. O cliente bloqueia o registro pelo contrato antigo, a publicação e o agendamento dos novos blocos. A RPC candidata declara `dispatch_allowed: false`. Uma galeria disponível para consulta administrativa não autoriza divulgação e não gera link público.
- `vercel.json` desabilita o deploy Git da branch de trabalho. Tema paralelo, catálogo da loja, galeria, checkout, pagamentos, webhooks, Connect AI e binário Windows ficaram fora das alterações.

## Contratos e limites pendentes

| Área | Evidência disponível | Condição para liberar |
| --- | --- | --- |
| SQL de revisão | Candidato, preflight, pós-teste e rollback versionados. | Conferir no ambiente os contratos `neo_campaign_editor_v1`, `neo_campaign_rich_admin_v1`, `neo_campaign_rich_device_v1`, `campaign_public_offer_v1`, `shop_catalog_offer_v1` e `shop_discount_plan`. Confirmar fontes autoritativas para restrições legais, documentais e de divulgação. |
| Rascunho remoto e envio | O novo bloco é local. O formato remoto legado segue preservado. | Versionar no servidor uma composição aprovada por produto. Revalidar mídia, autorização comercial por destinatário, divulgação, preço e validade na aprovação, agendamento e despacho. Mudança comercial relevante deve invalidar a versão aprovada. |
| App | Prévia de composição disponível no editor. | O renderer interno e o payload entregável ainda precisam de integração protegida pelas permissões do destinatário. A ficha só pode aparecer com link autorizado. |
| WhatsApp e Windows | O transporte revisado oferece `sendImage` com uma legenda e `sendFile` para mídia independente. O editor valida álbum contíguo de 2 a 4 fotos para rascunhos antigos. Existem candidatos de recibos com filhos e fence. | Homologar o álbum nativo e sua capacidade no Connect antes de liberar jobs. Confirmar destino, ordem, uma legenda principal, recibo de cada mídia, falha parcial, incerteza, deduplicação e retentativa sem reenvio. O limite de 2 a 4 é do rascunho atual, não uma homologação do transporte. |

A integração futura de foto única pode reaproveitar `sendImage` para enviar a legenda e o link na mesma mensagem após aprovação de servidor. Se a negociação de capacidade recusar o álbum, preserve o grupo e ofereça selecionar uma foto ou carregar uma composição. Nenhum fluxo novo envia ou fragmenta álbuns.

## Verificação, publicação e reversão

A linha de base executou 713 casos, com 709 aprovados e quatro falhas. Depois da mudança, a suíte executou 715 casos, com 711 aprovados e as mesmas quatro falhas. Build, check e diff passaram. Os testes novos cobrem acesso administrativo e negação, estados de visibilidade, ordem e autorização de galeria, divergência de preços e bloqueio de despacho. A prévia de Chromium usa somente dados fictícios e bloqueia chamadas externas, com iPhone X e 13 emulados, Android em paisagem, tablet e desktop nos temas existentes. Os cinco cenários passaram, incluindo falha de imagem, mídia fictícia, reabertura e bloqueio de envio. A emulação não cobre teclado de iOS real.

Depois de auditoria e autorização, aplicar primeiro o candidato de catálogo em homologação. Rodar o pós-teste e os casos fictícios. Manter os novos blocos em rascunho até que o servidor e cada canal satisfaçam as condições acima. Uma nova versão Windows, se necessária, deve ser independente e passar por negociação de capacidades antes de ser distribuída.

Para reverter, retorne ao commit de teste anterior, preserve as cópias locais dos rascunhos novos e execute o rollback apenas no ambiente em que a RPC candidata foi aplicada. O rollback remove a RPC, sem apagar produtos, mídias ou campanhas antigas. Não reaplique candidatos históricos sem revisar fingerprints.

A ponta final é publicada na [branch de campanha](https://github.com/neopep/App-NeoPep/tree/fix/campanhas-bloco-produto) e pode ser verificada com `git ls-remote origin refs/heads/fix/campanhas-bloco-produto`.

## Auditoria remota complementar — 30/11/2026

Consulta de metadados e definições em Teste e Produção, sem registros de produtos, pedidos ou membros. A RPC candidata ainda não existe nos dois bancos. Os contratos de autorização, ofertas, fotos e visibilidade estão presentes. O editor vigente usa `neo_private.campaign_admin_allowed()`, que exige associação a `admin_members` além de `neo_admin_access()`. Em Teste, este último também admite moderadores da comunidade; por isso a RPC candidata foi corrigida para usar a autorização mais restritiva do editor. Acrescentado cenário negativo de moderador, e preflight/postflight revisados.

Os modos de visibilidade permitidos são public, blocklist e allowlist; allowlist vazia equivale a ocultação comercial. As regras de visibilidade não comprovam permissão de divulgação. Os contratos de oferta pública e comercial não são equivalentes: o comercial admite fixed_unit e elegibilidade individual; o público exclui condições individuais e limites de uso. A divergência segue bloqueada no rascunho. Não alterar o cálculo da loja ou o contrato público sem revisão de elegibilidade de divulgação.

Teste já possui album_items, album_receipt, campaign_album_gate_v1 e os quatro triggers de validação/bloqueio; Produção ainda não possui essas estruturas. Não remover bloqueios, nem liberar filas ou transporte por suposição. O armazenamento remoto de product_draft e o renderer interno seguem pendentes; validar formatos com fixtures fictícias e rejeitar publicação sem autorização comprovada no servidor. Nenhuma migração ou envio foi executado nesta auditoria. A execução dos testes novos continua pendente.

## Continuação sobre d1bc4c9 — galeria e autorização

Corrigida a sintaxe das funções fictícias da suíte SQL. O teste executa a RPC com autorização de campanhas e confirma a recusa a moderador sem essa função. A consulta administrativa continua separada da autorização comercial.

O bloco aceita várias artes locais em uma seleção. A preparação preserva a ordem escolhida e a gravação no IndexedDB usa uma única transação. Seleção acima de 12 imagens ou com arquivo inválido é recusada por inteiro. O limite de composição é independente do limite de seis fotos do formulário de produto da loja e do transporte de álbuns. O Chromium validou erro de decodificação, limite excedido, adição, reabertura, restauração e despacho bloqueado em cinco perfis emulados. Nenhum arquivo foi enviado ao armazenamento remoto.

A revisão do código do Connect nesta revisão confirma `sendImage` com legenda e envio de mídia individual. A bridge não fornece `sendAlbum`. Manter a orientação de selecionar uma foto ou usar uma composição única. Não há instalador novo neste pacote. Os testes da bridge usam provedor simulado.

O contrato de versões de rascunho consultado ainda rejeita o tipo e os campos de `product_draft`. A persistência remota de composições e artes precisa de uma alteração coordenada nesse contrato e no armazenamento. A publicação e o agendamento permanecem bloqueados para o formato novo. Renderer interno, transporte e revisão de preços na entrega permanecem pendentes. Nenhuma migração, publicação ou envio foi realizado.

Build e check passaram. A suíte final executou 715 testes, com 711 aprovados e quatro falhas já registradas na linha de base: observação de localização (módulo ausente), comparação do cliente financeiro de Produção, link canônico de produto e instalação do PWA de Teste. Os dois testes do bloco e os sete testes simulados da bridge passaram. Não houve ensaio em aparelho físico.

## Etapa 014 — persistência privada candidata

O editor agora pode registrar e reabrir revisões de `product_draft` na lista de rascunhos estruturados. O contrato usa IDs de editor, propriedade, revisão esperada e identificador de requisição. Uma tabela privada separa essas revisões das campanhas despacháveis, inclusive após remover o último bloco de produto. As artes JPEG usam o bucket privado exclusivo `neo-campaign-draft-art`, com caminho associado ao proprietário e verificação de existência no banco. O rascunho guarda caminhos e mantém ordem, legenda, canal, destinos e horário pretendido. A retomada de uma versão pode assinar a arte privada em outra sessão. Anexos avulsos de mídia ainda locais bloqueiam o registro remoto para evitar perda de conteúdo.

Aplicar primeiro `preflight.sql` e verificar os contratos de Storage existentes e o predicado `neo_campaign_image_allowed`. Aplicar `catalogo.candidate.sql` se a RPC ainda não estiver instalada, depois `postflight.sql`, seguido de `rascunhos.candidate.sql`. Em homologação, gravar uma composição fictícia com arte, fechar a sessão e reabrir com o mesmo proprietário em outro dispositivo. Conferir negativa para outra conta, moderador e revisão concorrente. Verificar que não há campanhas ou jobs de envio criados pela RPC privada. Para reverter, use `rascunhos.rollback.sql` antes de reverter o frontend. A revogação conserva revisões e arte. Use o rollback de catálogo separadamente apenas se nenhuma funcionalidade ainda depender da RPC.

O contrato foi ensaiado em PGlite com dados fictícios. A suíte direcionada reproduziu as quatro falhas fora de campanhas tanto no SHA 203cd53 quanto no código alterado. O renderer por destinatário, a validação comercial no momento da entrega, a publicação e o agendamento do formato novo continuam pendentes. A bridge auditada ainda não fornece um transporte de álbum nativo homologado. Nenhuma migração, publicação ou envio remoto foi feito.

### Aplicação em Teste — 30/11/2026

No projeto `neopep-staging` (`qnuluspqfazdppciermw`), foram aplicadas as migrações `20261130134620 campaign_product_catalog_stage` e `20261130134628 campaign_product_revisions_stage`. O pós-teste confirmou RPC autenticada, bloqueio anônimo, tabela sem SELECT direto, RLS, bucket privado e as duas policies de Storage. Um ensaio transacional real confirmou gravação e leitura de um rascunho fictício, repetição idempotente e rejeição de revisão desatualizada. O ensaio fez rollback. Upload autenticado real e reabertura em outro dispositivo ainda não foram homologados.

A retomada de upload de arte verifica a igualdade dos bytes quando o Storage responde 409. A listagem de rascunhos privados continua disponível se as consultas legadas da Central falharem. A sequência e a reversão acima permanecem aplicáveis. O backend de Produção não foi alterado.

### Renderer interno — 30/11/2026

A referência de Produção `0e450cbf4f704cc9d7c764be8b8ffc76f3df7f77` foi encontrada no GitHub. O CSS servido pelo domínio público coincide byte a byte com o CSS desse commit. Na consolidação, aplicar os deltas de campanha sobre a versão publicada, preservando o CSS e os tokens de aparência. A consulta ao domínio não confirma os metadados internos do deployment Vercel.

O renderer existente aceita `product_draft` v1 em um payload de campanha. Ele consulta uma vez por diálogo o catálogo da sessão destinatária. Exibe informação comercial atual e apenas as fotos de galeria ainda autorizadas, na ordem selecionada. Produtos ausentes, ocultos, inativos ou indisponíveis não revelam legenda, preço ou fotos. Artes privadas ficam restritas ao editor até existir um contrato de entrega autorizado. O novo formato permanece fora do despacho legado.

Os testes dirigidos usam apenas um guia fictício. São testes da projeção do catálogo, sem publicação, agendamento ou transporte real. Faltam a autorização por publicação no servidor, revisão comercial antes da fila, publicação e agendamento do novo formato e confirmação por grupo. Nenhuma migração adicional foi aplicada.

### Connect Windows — recuperação de sessão

O provedor existente passou de cinco tentativas para retentativas progressivas enquanto a sessão registrada permanecer recuperável. Os intervalos nominais são 5, 15, 30, 60, 120, 240 e até 300 segundos, com jitter e um único temporizador. Abrir a conexão reinicia a contagem. Fechar a bridge cancela a recuperação. Revogação e substituição interrompem a recuperação. Se o provedor pedir QR para uma sessão registrada, a bridge indica sessão expirada, preserva o vínculo local e aguarda ação explícita. O teste simula eventos do provedor, progressão, teto, tentativas concorrentes, parada e autenticação expirada.

A mudança exige empacotar novamente o Connect Windows. Ainda é necessário verificar o processo minimizado, retomada após reinício e sessão silenciosa sem evento de desconexão em Windows. Heartbeat enriquecido, painel e comandos remotos autenticados continuam pendentes, assim como a autorização de publicação, agendamento e despacho do formato novo. Nenhuma migração, instalação, publicação ou mensagem remota foi realizada nesta rodada.

### Connect Windows — vigilância da sessão

O provedor consulta a conexão registrada a cada 15 segundos. Duas falhas consecutivas fazem o cliente entrar no fluxo existente de reconexão, mesmo sem evento de desconexão. Uma consulta pendente impede outra, e fechar a sessão cancela o monitoramento. A janela do WhatsApp pode ficar oculta e o Connect retoma o vínculo gravado depois que o heartbeat confirma um dispositivo aprovado. O heartbeat de disponibilidade do WhatsApp usa 15 segundos e impede sobreposição. O painel existente conserva a janela de 70 segundos para a validade do heartbeat.

A versão padrão do script de build de Teste passou para 0.2.10. O instalador requer Windows com PowerShell e compilador .NET Framework x64. A validação local usa a bridge simulada e não comprova comportamento em bandeja ou reinicialização em Windows físico. O painel ampliado, ações remotas, notificações administrativas e despacho do novo formato de campanhas continuam pendentes. Nesta rodada, nenhum contrato remoto, tema, fluxo de pagamentos ou Connect AI foi alterado.

### Auditoria de ciclo de vida do Connect Windows

O botão X da janela do WhatsApp encerrava o processo filho em `FormClosing`. O fechamento pelo usuário agora oculta a janela. A saída do Connect, a troca de conta e o logout chamam `ShutdownSession` explicitamente. O cofre e o monitor de sessão permanecem sob o mesmo ambiente e processo principal, com o mutex existente e proteção contra iniciar outro filho enquanto o atual estiver registrado.

O heartbeat local envia ping pela pipe herdada a cada 15 segundos. A bridge responde fora da fila de operações do provedor, sem acessar o cofre ou executar comandos. Após 60 segundos sem resposta ou saída do filho, o Connect encerra o filho anterior, mantém operações de envio interrompidas como incertas e tenta restaurar o vínculo gravado. O reinício exige cofre existente e é cancelado por logout ou encerramento. O teste da bridge cobre resposta durante uma operação pendente e parada após fechamento. O ciclo WinForms ainda precisa de ensaio em Windows com o instalador.

A comparação antes desta alteração mostrou 597 commits exclusivos desta branch e três da base de Produção `0e450cb`. Para a consolidação, criar uma branch a partir de `0e450cb` e transportar apenas os hunks do editor e renderer de campanhas, adaptadores correspondentes, candidatos SQL aprovados e deltas do Connect Windows/bridge. Revisar os arquivos baixados pelo build e resolver conflitos sobre a implementação publicada. Conferir que temas, checkout, loja, Mercado Pago, localização, PWA e Connect AI continuam na versão da base. Não promover nem mesclar integralmente a branch de campanhas.

O controle remoto pelo Admin e o fluxo novo de publicação, agendamento e despacho continuam pendentes. Nenhuma migração, implantação ou mensagem foi executada nesta rodada.

### Admin — heartbeat do Connect

A visão geral atualiza apenas o cartão de computadores a cada 15 segundos enquanto a aba estiver visível. O cálculo distingue o heartbeat da instalação da evidência recente de sessão WhatsApp da mesma instalação. Dispositivo revogado, data inválida e heartbeat vencido não contam como conectados. Em erro de atualização, o cartão passa a informar ausência de confirmação. O navegador consulta a RPC de diagnóstico existente e não cria comandos, jobs ou envios.

Em Produção, a leitura de metadados do Supabase encontrou um dispositivo aprovado reportando 0.2.29 e nenhuma release aprovada ou legada na tabela de distribuição. Isso confirma a versão reportada pelo dispositivo, sem confirmar um artefato distribuído. A conta GitHub desta sessão recebeu HTTP 404 no pipeline privado. Para ensaio local do candidato de Teste, use um checkout limpo em Windows PowerShell e a chave pública de atualização de Teste já aprovada: `& .\connect\windows\build.ps1 -Perfil Teste -Version 0.2.30 -PublisherPublicKey 'C:\seguro\publisher-public.xml' -Output 'C:\builds\NeoPepConnect-0.2.30'`. O manifesto assinado depende do processo privado e da chave correspondente. A versão final precisa ser conferida nesse canal antes de distribuição.

Continuam pendentes comandos remotos, pareamento, alertas, integração de publicação, agenda e despacho. A consolidação por deltas sobre `0e450cb` continua reservada para o pacote concluído. Nenhuma instalação, envio, alteração de Produção ou publicação foi realizada.

### Verificação de publicação de revisão privada

O editor consulta a nova RPC somente para a revisão salva, sem enviar o conteúdo do navegador como fonte de autorização. O servidor exige administrador de campanhas e propriedade da revisão mais recente. Reconsulta disponibilidade, preço atual, validade da oferta retornada e pertencimento das imagens à galeria. Artes privadas continuam fora da publicação. O retorno sinaliza bloqueio enquanto o ambiente não dispõe de um contrato de autorização comercial e de entrega para o formato novo. Em Teste, a inspeção confirmou a ausência de `shop_public_sale_authorizations` e `shop_public_information(uuid)`. Disponibilidade na loja não comprova autorização de divulgação.

A migração `campaign_product_publication_check_stage` foi aplicada somente em `qnuluspqfazdppciermw`. A verificação remota confirmou o grant autenticado e a ausência de acesso anônimo. Para reversão, revogar EXECUTE de authenticated em `public.neo_campaign_product_publication_check_v1(uuid,integer)` e atualizar o cache do PostgREST. A RPC não cria publicação, agendamento ou job. O despacho legado permanece intacto. Build, check e sete testes direcionados passaram, incluindo revisão desatualizada, tentativas entre contas e mídia privada.

### Auditoria ChatGPT — diagnóstico da conexão real (30/11/2026)

As definições e metadados dos dois bancos foram comparados sem consultar registros de catálogo, pedidos ou credenciais. Os contratos `shop_public_sale_authorizations` e `shop_public_information(uuid)` não existem em nenhum dos dois ambientes. A loja privada e suas permissões existentes não devem ser confundidas com autorização de divulgação externa. Não reativar a vitrine pública retirada do escopo. Para App interno, reutilizar a autorização de campanhas e a projeção por destinatário autenticado, mantendo a autorização comercial externa separada. O formato novo ainda precisa de integração de servidor com publicação, agenda e despacho; nenhum bloqueio comercial foi removido.

O painel usava `connect_sessions`, alimentada pelo provedor de simulação, como evidência de sessão WhatsApp. O candidato `connect-health.candidate.sql` acrescenta a ação de leitura `health` a `neo_connect_admin` com guarda de fingerprint e autorização administrativa existente. Consulta `connect_devices` e `connect_wa_connections` com vínculo de proprietário/instalação, sem devolver credenciais ou dados de conta. O polling usa horário do servidor e não dispara a manutenção de tarefas da ação snapshot. O frontend distingue estado desconectado confirmado de ausência de evidência e nunca usa uma sessão simulada como conexão real. O Windows agora reporta transições de desconexão e serializa as notificações de estado da mesma instalação, mantendo o último estado conectado condicionado à saúde local.

A migração `campaign_connect_health_stage` foi aplicada somente no projeto Teste `qnuluspqfazdppciermw`. Pós-verificação: ação instalada, EXECUTE anônimo negado, autenticado concedido, sem sessão e usuário não administrador rejeitados; teste de formato administrativo em transação revertida aprovado, sem retornar dados operacionais. Produção conserva o fingerprint original e não recebeu a ação. O JavaScript remoto foi validado sintaticamente e nove casos fictícios de estado passaram. Não foi executada a suíte completa, nem compilado o WinForms. O rollback protegido está em `connect-health.rollback.sql`. A interface ainda não foi publicada na Vercel.

Limite atual: o heartbeat real depende de vínculo previamente sincronizado no servidor; comandos remotos, pareamento, indicadores no editor, alertas e instalador assinado continuam pendentes. As alterações devem ser transferidas seletivamente à base de Produção `0e450cb` somente após a homologação. Não publicar a branch divergente.

### ChatGPT — publicação interna, agenda e substituição de revisão em Teste (30/11/2026)

Migrados exclusivamente no Supabase Teste: `campaign_product_app_publication_stage` e `campaign_product_app_reschedule_stage`, candidatos `publicacao-app-teste.candidate.sql` e `publicacao-app-reagendar.candidate.sql`. A função de preflight pode autorizar somente `test_app_only`, para revisão App salva e última, administrador proprietário, gate de Teste habilitado e contas permitidas. Reutiliza `neo_campaign_test_admin_v1` e `neo_campaign_test_visit_v1`, sem nova fila. As mídias de galeria são revalidadas; artes personalizadas privadas continuam bloqueadas. Não publica preço congelado no payload: renderer consulta o catálogo autenticado. A projeção de entrega no servidor suprime bloco/caption/imagens de produto indisponível ou não autorizado. A divulgação externa/WhatsApp e push novo não foram liberados. O gate de Teste conserva a lista autorizada existente, não segmentação de Produção.

O editor passa a exigir confirmação explícita do escopo, revisão e audiência antes de enviar o intent de publicação de Teste; inclui histórico e botão de substituição de agendamento por nova revisão salva. O servidor faz substituição atômica, exige lote futuro do mesmo proprietário/editor, revisão superior e data futura; rejeita outro agendamento futuro ativo para o editor. Falha no novo lote reverte o cancelamento anterior. Retry com a mesma chave não cria duplicidade. O frontend e seu cache de script foram versionados; não houve deployment.

Ensaios SQL remotos, com produto fictício e transações revertidas: publicação, revisão desatualizada, idempotência, ausência de legenda no corpo genérico, revalidação após estoque zerado, cancelamento, agenda futura, substituição de revisão, rejeição de segundo agendamento, audiência alterada mantendo o anterior, consulta real da RPC de visita e confirmação de exibição, bloqueio de arte privada. Ensaio integrado registrado em `publicacao-app-teste.verify.sql`. JS validado sintaticamente e 11 cenários da função de intent aprovados por execução isolada; teste permanente `tests/campaign-product-app-intent.test.cjs` incluído. Suíte completa e Chromium não executados nesta rodada.

Pós-verificação: gate de Teste desabilitado, zero destinatários habilitados, zero produtos fictícios e zero campanhas fictícias remanescentes após rollback; confirmar novamente antes de habilitar. EXECUTE anônimo da RPC administrativa negado, helpers privados sem EXECUTE para authenticated. Advisor indica o aviso geral de RPC SECURITY DEFINER acessível a autenticados (contratos existentes); autorização continua exigida nos corpos das RPCs. O rollback protegido `publicacao-app-teste.rollback.sql` restaura as três definições anteriores, hashes conferidos, e recusa execução se houver lotes do novo formato a revisar.

Próximos passos: adaptar publicação oficial App de Produção e sua Central sem copiar contratos de Teste, homologar upload/galeria e fluxo visual autenticado, terminar controle remoto Connect, despacho WhatsApp autorizado e histórico, instalador Windows, integração seletiva sobre 0e450cb. Nenhuma migração ou publicação em Produção. Não publicar esta branch divergente diretamente.
