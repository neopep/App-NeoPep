# NeoPep Connect AI — mídia privada de Produção

Base cumulativa `ee38e47`, Produção publicada READY `81ae188`, Teste publicado READY `fe6ed77`. O HEAD Windows `1e12d21` foi consultado sem alterá-lo. O piloto textual V2 continua independente.

O adaptador privado reutiliza o scanner, a confirmação de versão do Storage e a leitura com hash. Produção exige o perfil canônico, os escopos de leitura e rascunhos e os gates comuns, além de `NEO_CONNECT_AI_PRODUCTION_JPEG`, `PRODUCTION_PRIVATE_VALIDATOR` e um segredo exclusivo do validador de Produção. O candidato SQL exige o gate independente `media_enabled`. O piloto admite somente JPEG WhatsApp até 1 MiB. Os limites de PDF e MP4 de Teste não foram transportados. MIME declarado, assinatura, tamanho, análise integral, SHA-256 e versão são requisitos distintos. Não há repetição automática de upload incerto nem sobrescrita.

A preparação isolada de rascunho usa os blocos nativos, preserva IDs, ordem e o marcador de legenda geral na primeira foto. Referências de produto e documento são resolvidas pelo catálogo; documento também passa pelo acesso nativo da Biblioteca. A função não usa caminhos, nomes, preços ou links fornecidos pelo cliente como referência. Galeria comercial estruturada, selo e oferta continuam no fluxo nativo de produto existente da candidata, sem porte ao gravador de Produção nesta revisão.

## Integração coordenada

- `media-production-broker.patch` está separado do runtime e passa em `git apply --check`. Restringe o broker de Produção ao gate JPEG e à conexão verificada. Revisar separadamente contra a revisão do Worker realmente implantado. O candidato SQL continua o responsável por titularidade, revisão, lease e versão. A reversão desabilita o gate e retira EXECUTE do broker preservando comprovantes e dados.
- O router, catálogo e OAuth compartilhados permanecem intactos. A próxima revisão precisa adaptar o router e a autorização fresca para o perfil de Produção, sempre atrás do mesmo gate e sem reaproveitar sessão, chaves ou credenciais de Teste. Anunciar capacidade apenas com o contrato e bindings disponíveis.
- O gravador textual de Produção ainda não aceita a composição rica. Pode-se usar a preparação isolada como entrada para um contrato de rascunho dedicado. A gravação deve revalidar proprietário, revisão, escopo e versão do objeto na transação nativa, conservar idempotência e impedir mutação fora de rascunho. O caminho privado do objeto nunca deve ser aceito pelo router diretamente.
- Antes da homologação real, verificar hashes SQL, ACL/RLS do bucket, bindings privados e alcance da retenção. Executar em modo sem despacho com fixtures. Testar abertura e edição nos dois sentidos. Provar a integridade dos bytes até a leitura pelo executor antes de autorizar publicação. Para PDF, MP4 e galeria comercial, revisar separadamente os contratos e limites efetivos do editor, validador e executor. Preservar a frente Windows.

A suíte SQL usa esquema sintético descartável com hashes dos stubs somente no ensaio. Ela não comprova que as estruturas reais permaneçam iguais. As solicitações do scanner, broker e Storage no teste JavaScript são simuladas.

## Gravador JPEG candidato

Instale, em ensaio descartável, os tickets JPEG com gate fechado antes de `drafts-jpeg.production.candidate.sql`. O SQL confere o hash da Central e não substitui o gravador textual. O novo contrato é `neo_connect_ai_jpeg_draft_v1(p_connection_id uuid,p_data jsonb)`. Para foto nova, envie apenas `ticket_id` no bloco. Para foto carregada do editor, preserve os campos nativos e altere somente legenda e modo. O servidor inspeciona Storage e ticket na transação, valida a revisão e chama `neo_campaign_central_v1('save', ...)`. Horário e destinos são vazios na criação e preservados em edições. Lotes existentes e revisões privadas de produto bloqueiam a gravação. O replay aceita a mesma operação na revisão resultante, sem criar nova revisão. A RPC não tem ação de despacho.

`productionJpegWriteArgs` monta esse envelope e retira caminhos dos blocos com tickets. O router deverá autorizar o cliente antes de aceitar o envelope e encaminhar ao novo RPC sem alterar o catálogo de texto, após revisão coordenada. A reversão retira a permissão do RPC e mantém rascunhos e recibos. Para desativar também a transferência, utilize a reversão de tickets e feche os gates da rota.

O contrato candidato aceita fotos JPEG e textos novos, e preserva blocos já presentes que não foram alterados. A escrita de novos produtos, referências da Biblioteca, PDF e MP4 requer validação própria no servidor. A composição local desses seletores não autoriza persistência nem publicação. O ensaio usa uma Central simulada com o mesmo envelope e revisões, e precisa ser repetido contra o contrato efetivo antes da instalação.

O módulo também oferece `createProductionJpegWriter`, desativado por padrão. Quando configurado, verifica a identidade no endpoint oficial de Produção e faz uma única chamada à RPC dedicada. Em resultado incerto o cliente deve ler a revisão e só repetir a mesma operação com a mesma chave de idempotência.

## Ensaio de integridade até o executor

Use uma foto sintética com SHA-256 conhecido. Após salvar pelo RPC, confira que o objeto apontado pelo bloco nativo coincide com o ticket e que o Storage mantém a versão registrada. Com despacho bloqueado e em ambiente isolado, prepare a fila pela rotina nativa, compare por ocorrência e posição a revisão salva, os IDs dos blocos e a versão do objeto. Teste substituição pelos mesmos bytes, por bytes diferentes e remoção. Antes de qualquer envio, obtenha o JPEG pela rota efetivamente usada pelo Windows e compare o SHA-256 do buffer, sem baixar uma segunda cópia para envio. Confira retenção até estado terminal e teste que uma falha impede a chamada ao transporte.

A versão registrada no ticket valida a gravação do rascunho, mas não fixa bytes até execução. Se a rota do Windows não tiver retenção imutável, a alternativa separada em `media-buffer-proof.mjs` exige digest, tamanho e MIME por item e uma capacidade nova do executor. Nenhum executor foi modificado.

## Extensão candidata para originais

Os mesmos tickets e gravador agora aceitam PDF e MP4 privados no formato nativo `file` quando `NEO_CONNECT_AI_PRODUCTION_ORIGINALS` e `media_originals_enabled` forem ambos autorizados. Os dois gates começam fechados. O nome do arquivo vem do ticket, tem até 120 caracteres e termina na extensão correspondente. O piloto limita originais a 5 MiB e mantém JPEG em 1 MiB. A validação usa scanner, SHA-256, versão do Storage, metadata e o validador nativo `campaign_original_valid`. O bucket de originais precisa existir e ser privado. O ensaio descartável cobre PDF e MP4, MIME incompatível, limite e persistência de nome e caminho. Ele não exercita o executor real. O nome da RPC candidata permanece igual para preservar o caminho JPEG.

A integração do MCP deve manter o piloto textual e o router atuais em uso enquanto a rota de binários e o adaptador rico forem revisados. O patch de broker permanece separado. Use exclusivamente `productionOriginals=true` na composição e no gravador após comprovar a capacidade do ambiente. As opções comerciais e os seletores da Biblioteca não equivalem à autorização para gravar novos blocos comerciais ou copiar anexos.

O ensaio de sequência em `verifyNativeMediaSequence` verifica publicação, versão do rascunho, bloco, ordem, versão Storage, MIME, tamanho e digest. A função recebe o download por parâmetro, não chama o transporte e rejeita objetos ausentes, reordenados ou substituídos. Para usar esse ensaio com a fila real, o contrato nativo deve disponibilizar esses campos por item da IA e o download precisa informar a versão efetivamente lida. Se o Windows não puder apresentar e entregar ao transporte o mesmo buffer verificado, será necessária uma extensão de capacidade no executor ou comprovação de retenção imutável no caminho já instalado. O teste atual é sintético.

O planejador comercial de Produção usa `neo_campaign_product_draft_v1('get')` e a mesma preparação de galeria de Teste, com até 12 posições, legendas e marcador geral. Rejeita oferta expirada e rascunho de outro titular. Preço final, selo e link devem continuar sendo montados pela prévia nativa após a gravação autorizada. O planejador não chama o publicador. `prepareProductionMediaEdit` prepara edição sobre o snapshot nativo já autorizado, com revisão, ordem, remoção ou alteração de legenda e texto separado. As duas rotinas têm testes sintéticos.

Para ligar as rotinas ao servidor MCP, preserve a autorização textual existente. O broker separado é o primeiro patch revisável. O futuro adaptador de operações deve obter o snapshot nativo com titular/revisão e, antes de toda escrita, confirmar escopos e gates. Encaminhe mídia somente ao RPC dedicado, resolva preço e link no servidor e nunca devolva caminhos privados no resultado público. A escrita comercial e a cópia de mídias da Biblioteca ainda exigem contratos de gravação dedicados, além da homologação visual e de edição no editor real.

## Gravação e integração coordenada

- O adaptador comercial de Produção carrega campanha e publicação pelo contrato nativo, confirma revisão, autoriza novamente a conexão antes de `product_save` e consulta `product_preview` após o recibo. Se a prévia falhar depois de salvar, retorna a revisão confirmada e a indisponibilidade da prévia. Não repete a gravação nem publica. Preço final, selo e link permanecem a cargo do renderizador nativo. A prévia real desses campos ainda deve ser observada com destino e produto sintéticos autorizados.
- A RPC dedicada de mídia resolve referências novas de Biblioteca no catálogo nativo e em `neo_library('get')` com a mesma sessão autorizada, no momento da gravação. Só persiste ID, label nativo e legenda. Revogação impede nova referência. Cópia de anexos segue pendente: a autorização de originais/preview da Biblioteca é independente da autorização do material e do download, e exige comprovante de cópia e redigest. O gravador não aceita caminho fornecido pelo cliente.
- `production-media-mcp-adapter.mjs` conecta as operações ricas às callbacks de autorização, carregamento nativo e gravação. O patch separado do broker passa em `git apply --check`. A integração de rotas e descritores do Worker publicado não foi feita: o proxy recusou a conexão com o host MCP e o artefato implantado não ficou disponível neste workspace. O Worker amplo da candidata tem restrições Teste-only e não deve substituir o Worker ativo. Após recuperar o artefato, injete o adaptador apenas em chamadas ricas, mantenha o roteamento textual e a leitura App atuais e ensaie o catálogo e as permissões do piloto antes de considerar deploy.

## Limites e ensaio Windows

A revisão Windows `1e12d21c` tem guardas de 1 MiB por foto JPEG, 5 MiB para PDF e 50 MiB para vídeo em caminho com capacidade nativa. O código Windows anterior na base candidata guarda 25 MiB para vídeo. Esses números são guardas do código nessas revisões, não evidência da capacidade instalada nem do limite de API/Storage. O piloto da IA continua em 1 MiB JPEG e 5 MiB PDF/MP4 porque seus contratos de transferência e validador têm esses limites.

O downloader Windows usa bucket/caminho autenticado. O contrato inspecionado não fornece revisão dos bytes ao transporte, e o caminho MP4 pode recodificar antes de enviar. O patch `windows-0236-media-buffer.patch`, separado e aplicável ao fonte `1e12d21c`, conserva a conversão e verifica a origem e o próprio buffer entregue ao transporte em operações com prova obrigatória. A fila precisa exigir `verified_media_buffer_v1` antes de conceder claim/start, indicar `media_integrity_required` apenas para mídia da IA e devolver o digest aprovado por item. Para MP4 convertido é necessário aprovar também o digest da versão que realmente irá ao transporte. Se a conversão não produzir bytes reproduzíveis, deve-se preparar e preservar a versão aprovada antes da confirmação ou manter o envio bloqueado. O patch não foi aplicado ou compilado no Windows.

Homologação proposta, com despacho bloqueado: guardar o snapshot do catálogo e a revisão de um produto fictício com oferta, salvar galeria, verificar preço/selo/link no editor e editar nos dois sentidos. Repetir com uma publicação contendo JPEG, PDF, MP4 e referência de Biblioteca. Revogar a referência, substituir o arquivo e repetir a mesma chave de escrita. Conferir recibos e ausência de lote. Ensaiar a fila isolada com manifestos sintéticos e bloquear o transporte, comparando hash antes e depois da conversão. Reverter com os SQLs de rollback existentes e retirar o adaptador da configuração, preservando recibos e rascunhos.

## Execução 04 — contrato para cópia e multicampanha

`createProductionRichCopy` fica desligado por padrão e pode ser ligado
ao adaptador privado v74 sem substituir o Worker. A prévia recebe origem,
canal de destino e identidade autorizada. Retorna o ID da prévia e códigos
de incompatibilidade. A cópia recebe o mesmo alvo, ID de prévia e ID de
solicitação. O recibo público confirma apenas a criação de rascunho.

O adaptador nativo deve vincular a prévia ao titular, à sessão, aos canais
e aos fingerprints das revisões, incluindo ordem, IDs de bloco, legendas,
metadados comerciais e versões SHA-256 das mídias. Sob bloqueio e em ordem
estável de IDs, revalidar o snapshot, inclusive autorização de Biblioteca
e possibilidade de cópia, e criar os rascunhos com retenção independente.
Persistir o recibo junto à criação e devolver o mesmo recibo no replay
do mesmo pedido. Conflito ou incompatibilidade aborta a transação inteira.
Arquivos copiados precisam ter sua versão e digest verificados antes da
vinculação. Para o motor multicampanha, manter aprovados em ordem os mesmos
snapshots e repetir a validação nativa dentro da transação do lote pai.
Os testes locais usam callbacks sintéticas para o novo adaptador e não
homologam a cópia física, a concorrência do banco de Produção ou o editor
autenticado. A interface e o selo IA ficaram fora do diff.

O patch isolado de integridade do Windows passou em `git apply --check`
sobre a candidata 0.2.38 `41fd839ddd825bb388b3ff86f46978ac0031f6e1`.
Antes de ampliar a capacidade, homologar o digest dos bytes finais MP4 e
a negociação de claim/start. O patch ficou separado do executável.

## 04/12/2026 — C13, diagnóstico e retomada

Os checkpoints c881cf09 e 850277b7 situam a interrupção entre a emissão
persistida do ticket e a aquisição do lease. A causa exata permanece
indeterminada. Para o caminho inicial privado, registrar marcadores
fixos antes/depois de issue, leitura, validação, nova autorização da
origem, claim/upload e resolução. O caminho de retomada candidato usa
`resumeRetainedCopy` e sinaliza a fase que falhou sem registrar dados
da mídia ou da sessão.

Antes de retomar, consultar o cursor e os recibos usando o mesmo
request ID e fingerprint. O callback `inspect` deve conferir
titular, revisão, validade e identidade do ticket/reserva, além da
ausência de objeto no destino. Só prossiga com ticket issued, sem lease
e sem objeto. Se stored, resolva o recibo com validação nativa. Em estado
incerto, preserve para reconciliação. Não renovar reservas vencidas
automaticamente. `validateSource` valida a versão, MIME, tamanho e
SHA-256 em relação à origem autorizada. `uploadIssued` deve revalidar
a origem e adquirir o lease atomicamente antes da escrita pelo
mecanismo existente. Reutilize o buffer validado. Uma resposta perdida
exige nova consulta do mesmo ticket antes de qualquer nova tentativa.
As callbacks dependem dos módulos exatos da v76 e foram simuladas
no ensaio local. Para reversão, desconectar o adaptador e manter
reservas, tickets, objetos, originais e recibos.

Os snapshots e a esteira Windows privada retornaram HTTP 404 nesta
sessão. O ensaio do pacote 93e06803 com definições reais e a distribuição
assinada 0.2.39 ficam pendentes. Em ambiente autorizado, confira
os fingerprints e as sete âncoras, execute o ensaio descartável com
os snapshots privados e valide os dois perfis Windows. Na esteira
oficial, confira o SHA aprovado, confiança do atualizador existente,
Authenticode, tamanho e hash pós-assinatura. Mantenha o instalador
assinado anterior como referência de reversão. Nenhuma assinatura,
distribuição, nova reserva, exclusão, deploy ou disparo nesta rodada.
