# NeoPep Connect AI — diagnóstico após emissão de ticket

Em 03/12/2026, o checkpoint registrava Worker v66 com 66 ferramentas e
um JPEG de 450.716 bytes com ticket issued, sem lease e sem objeto.
O estado delimita a investigação até a aquisição do lease, sem comprovar
a causa. Preservar o ticket e evitar novo download ou upload em Produção
até a revisão da causa e a aprovação da homologação.

O módulo isolado registra eventos fixos por etapa. Em uma candidata
privada baseada na v66, ligar o wrapper aos pontos existentes de
uploadChatJpeg, inspeção do ticket, verifiedPlan, inspectUpload,
validateFull, authorizeCurrent, broker de sessão, claim e Storage PUT.
Preservar a ordem original e o tratamento de erros em cada ponto.
Para validação e autorização booleanas, passar `value => value === true`
como terceiro argumento. O wrapper não consulta serviços nem reexecuta
a operação. Registrar o estágio sem incluir IDs, conteúdo, URLs,
hashes privados, mensagens de exceção ou tokens.

Executar `node --test media-stage-trace.test.mjs`. Os testes isolam
falhas, rejeição booleana e erro do logger. Para integrar, conferir os
hashes dos módulos v66, ensaiar o adaptador com JPEG sintético de tamanho
próximo ao observado, verificar zero PUT antes de claim, uma escrita
na trajetória de sucesso e ausência de reenvio após falha incerta.
Conferir os hashes do candidato, preservar a v66 como rollback e obter
aprovação antes de qualquer implantação. Manter o teto vigente de 1 MiB
e conversão PNG/WebP desativada até validar isolamento, memória, dimensões
e bytes certificados no serviço privado.

## Plugin no Codex

Na interface desktop compatível, usar o seletor de plugins e instalar a
versão aprovada do marketplace disponível no workspace. Conectar a conta
via OAuth quando solicitado e abrir uma nova sessão. Em Codex CLI, o
navegador de instalação é `/plugins`. A execução de `get_capabilities`
nessa mesma sessão é o critério de visibilidade. Selecionar por @ apenas
invoca um plugin disponível no contexto.

A configuração local não comprova instalação no executor Cloud. Conferir
a política de rede e a disponibilidade de ferramentas do workspace para
a superfície Cloud selecionada. Classificar um 403 por origem (proxy
Cloud ou servidor) antes de mexer no pacote ou solicitar mudanças de
rede. Usar o mesmo endpoint Streamable HTTP
`https://connect.neopep.com.br/mcp`, OAuth da própria conta e permissões
já aprovadas. O pacote público 1.0.5 anuncia somente leitura. A atualização
da V2 deve partir do seu manifesto e catálogo reais.

- https://learn.chatgpt.com/docs/plugins
- https://learn.chatgpt.com/docs/extend/mcp?surface=cli
- https://learn.chatgpt.com/docs/environments/cloud-environment

## Estado da retomada

App-NeoPep main em db313cf5 e checkpoint em 0c63a2c3 quando consultados.
Os repositórios privados de Connect AI e Build retornaram HTTP 404
nesta sessão. A fonte exata da v66 e o pacote V2 vigente não estavam
disponíveis nos checkouts locais. O módulo ainda precisa ser integrado
e testado na candidata privada. Não houve acesso operacional ao MCP,
novo ticket, upload, deploy, SQL remoto, assinatura, merge ou disparo.
