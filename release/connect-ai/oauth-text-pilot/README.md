# Piloto OAuth de rascunhos textuais em Teste

A troca do código registrada pelo provedor comprova que o servidor emitiu
credenciais. O aceite e a persistência dessas credenciais pelo ChatGPT
ainda precisam ser observados em Teste.

Foram identificados três problemas no código candidato de referência do
Worker. O catálogo ocultava as ferramentas de escrita do usuário que
precisava descobrir o escopo adicional. O refresh exigia que o cliente
repetisse `resource`, mesmo quando o grant já estava vinculado ao único
recurso do emissor. A validação de `scope` ocorria depois da rotação, o
que podia consumir a credencial anterior e retornar erro. A versão
corrigida declara `securitySchemes` no descritor e em `_meta`, retorna
`mcp/www_authenticate` com `insufficient_scope` e confere o escopo antes
de consumir o grant. Para refresh sem `resource` explícito, mantém a
audiência do emissor e rejeita um recurso diferente quando informado.

## Aplicação em Teste

1. Confirmar o deployment ativo do Worker e do broker de Teste no
   Cloudflare e guardar seus IDs para reversão. O commit web
   `3491f9eb` usa outro contrato e não é a base deste patch.
2. Recuperar as fontes e os lockfiles do Worker efetivamente publicado.
   `preview-4.patch` foi preparado sobre a referência Git
   `4650e936a8a53871d10fea926f1fcc2bafef6df7` (contrato preview.4).
   Executar `git apply --check` antes da aplicação. Se o bundle tiver
   outra origem, conferir os três arquivos e adaptar só esses trechos.
3. Compilar e testar os dois componentes com os bindings existentes.
   Aplicar primeiro o broker e depois o Worker, exclusivamente em Teste.
   Preservar domínios, segredos, Hyperdrive, políticas e a configuração dos
   gates. Nenhum SQL novo é necessário para a correção OAuth.
4. Confirmar os metadados do recurso, emissor, JWKS, CIMD e callback.
   Atualizar o aplicativo MCP de Teste no ChatGPT para recarregar os
   descritores. Testar primeiro uma conexão de leitura e então acionar uma
   ferramenta de rascunho. O host deve oferecer autorização adicional.
   Na tela NeoPep, conferir que está sendo solicitado consentimento
   explícito para leitura e rascunhos antes de confirmar.
5. Com conteúdo fictício, criar uma campanha e uma publicação textual de
   Teste. Conferir no editor, alterar manualmente e consultar pelo MCP.
   Alterar novamente pelo MCP usando a revisão atual e conferir no editor.
   Repetir o mesmo request ID e tentar uma revisão antiga. Confirmar
   idempotência, conflito da revisão antiga e ausência de lote de envio.
   Usar rascunhos sem destino, horário, mídia ou produto. Consultar os
   resultados apenas pela conexão de Teste.
6. Após cinco minutos, testar a renovação no mesmo cliente, enquanto a
   sessão NeoPep ainda está válida. Registrar somente status, escopo,
   etapa e versão do Worker. Após expiração/revogação da sessão NeoPep,
   a autorização atual deve falhar e exigir nova autenticação.

## Reversão

Reverter primeiro o Worker e depois o broker para os deployments
registrados no passo 1. Para reversão no código, usar
`git apply -R --check preview-4.patch` antes de reverter o patch.
Preservar as sessões, os rascunhos e o histórico. Se uma autorização
sintética precisar ser retirada, usar a revogação individual existente.
