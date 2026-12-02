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
