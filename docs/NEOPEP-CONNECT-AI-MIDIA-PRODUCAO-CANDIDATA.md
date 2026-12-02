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
