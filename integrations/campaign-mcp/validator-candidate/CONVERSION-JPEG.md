# Conversão JPEG para anexos fileParams

Base de Campanhas b5c9ebca11e8718de25df19954cb7bb3a7a71c28.
Conversor reaproveitado sem alterações de
0fa7467692357f5dd6eb543419ee300ef3d97a6a. O Worker continua no v60.

## Ponto de integração

A instalação candidata de Produção monta o gateway operacional privado
em 127.0.0.1:8790 e delega a validação ao parser e scanner atuais.
O Worker alcança esse serviço via VPC. A extensão `with_conversion`
envolve o mesmo handler e adiciona `POST /convert-jpeg`. Não inicia
outro servidor. Reusa autenticação, gate de validação, limites de
conexões e callback de certificação. O gate adicional de conversão
fica fechado por padrão. Integrar ao instalador do host em mudança
separada após o aceite.

```python
handler = with_conversion(
    make_operational_handler(secret, ready=ready, validate=validate, enabled=enabled),
    convert=make_sandbox_converter(reviewed_local_image_id),
    validate=validate,
    conversion_enabled=explicit_conversion_gate,
)
```

O conversor Linux roda em container rootless sem rede, mounts ou
credenciais, com filesystem somente leitura, capabilities removidas,
limites de CPU, processos, memória e stdout. Construir com
`Dockerfile.jpeg-converter` e passar um `REVIEWED_IMAGE` por digest
com Node 24, ImageMagick 7 em /usr/bin/magick e coders PNG/WebP/JPEG.
Conferir política e versões dentro da imagem, executar testes e usar o
ID local resultante. Um processo de conversão por vez. Decodificação
usa stdin, o envelope rejeita CRC PNG inválido, containers truncados
e animações APNG/WebP. A imagem passa pelo limite de 16 megapixels do
conversor e é reduzida até 2048 px no lado maior, sem ampliar. A
orientação é aplicada antes da remoção de metadados e transparências
são compostas sobre branco. A qualidade JPEG padrão é 88.

## Contrato do adaptador

1. Buscar a referência fileParams somente pelo processo autorizado e
   validar a origem, o caminho, a sessão, o tipo e o limite. JPG segue
   a validação existente. PNG/WebP de uma foto usam esta extensão.
2. Enviar bytes PNG/WebP, com `Authorization: Bearer <credencial privada>`,
   `X-Neo-Validation-Policy: neopep-media-validation-v1`,
   `Content-Type` exato e `Content-Length` único de até 12 MiB. HTTP sem
   redirects e sem expor essa rota a clientes públicos.
3. HTTP 200 devolve somente JPEG binário certificado, de até 1 MiB.
   Conferir `Content-Type: image/jpeg`, tamanho efetivo e
   `X-Neo-SHA256` contra os bytes lidos, além da política no cabeçalho.
   O gateway só responde 200 após o validador existente devolver recibo
   integral com MIME, tamanho e SHA-256 iguais aos do JPEG convertido,
   parser completo e `contentSafety=true`.
4. Só emitir ticket JPEG depois dessa conferência, com extensão .jpg e
   tamanho do resultado. Associar o hash do resultado à revisão e ao
   upload de forma idempotente. Em uma tentativa repetida, reconciliar
   o ticket e o hash já registrados antes de qualquer PUT. Se nova
   conversão mudar o hash, interromper a repetição.
5. Erros não retornam JPEG, credencial ou detalhes das ferramentas.
   403 indica autorização, 400 cabeçalho/formato não aceito, 408
   leitura expirada, 413 tamanho de entrada, 422 conversão ou
   certificação recusada e 503 indisponibilidade, concorrência ou gate.

O gateway conserva o prazo de conexão existente. As etapas de leitura,
conversão e scanner compartilham essa janela. Medir tempo total e
comportamento em timeout no container e VPC descartáveis antes de
autorizar integração. Nenhum limite do Worker foi alterado.

## Ensaios e rollback

Na raiz do repositório, extrair os módulos públicos de fixture para um
diretório temporário e rodar sem acesso a banco, Storage ou Worker:

```sh
fixture=$(mktemp -d)
dir=integrations/campaign-mcp/validator-candidate
for module in operational_gateway.py gateway.py validator.py; do
  git show "fb81dce0f2dae4a6c11fdd8cf2bbff3f77f54ab3:$dir/$module" > "$fixture/$module" || exit 1
done
PYTHONPATH="$fixture" python3 -B "$dir/test_conversion_gateway.py"
NEO_IMAGE_MAGICK="$(command -v magick)" node --test connect/whatsapp-lab/test/image-to-jpeg.test.mjs
rm -r "$fixture"
```

Os testes usam PNG, WebP e JPEG reais, ImageMagick 7 e o parser JPEG
existente. O scanner é simulado. A imagem rootless e o serviço VPC
ainda requerem ensaio com o scanner oficial e o orçamento de tempo
real. Nenhum deploy, gate ou adaptador Worker foi modificado.

Rollback: fechar o gate de conversão, remover a extensão da composição
do handler e voltar ao validador anterior. Preservar tickets e
recibos já certificados. A retirada da rota não modifica objetos
armazenados. O caminho JPEG original continua usando /validate.

## Evidências de homologação local

O daemon Docker era rootless. A imagem diagnóstica usou Node 24.22.1
(Debian 13) e binários locais do ImageMagick 7.1.1-43. A receita
`Dockerfile.jpeg-base` fixa o digest da imagem oficial e a versão do
pacote ImageMagick. O proxy respondeu HTTP 403 ao repositório Debian
durante a construção da receita. A imagem diagnóstica tem valor
somente para os ensaios locais de runtime.

O processo executou como UID 65532, com apenas loopback, capacidades
efetivas zeradas, `NoNewPrivs=1` e escrita em `/tmp` recusada com
`EROFS`. O comando não monta volumes nem passa credenciais.
O daemon estava com driver de cgroups `none`. O kernel reportou
34.359.738.368 bytes de memória, swap e processos sem limite e quota
de quatro CPUs. O sandbox agora exige limites efetivos de 256 MiB,
swap zero, até 32 processos e quota de até uma CPU. O ensaio estrito
recusou a execução com saída 1 e zero bytes de stdout.

O arquivo `conversion-jpeg-benchmark.json` contém 18 medições HTTP
locais em imagens sintéticas codificadas em formatos reais. JPEG
passou pela rota /validate e PNG/WebP pela rota /convert-jpeg.
Foi usado o parser JPEG real com recibo de scanner simulado. Foram
medidos separadamente conversão, parser e tempo HTTP total. O maior
PNG de entrada tinha 4.767.786 bytes. A segunda conversão concorrente
recebeu 503. Um corpo parcial recebeu 408 após cerca de três segundos.

## Atualização candidata

1. Construir a base no ambiente autorizado com acesso HTTPS ao Debian
   e registrar a arquitetura, o digest oficial resolvido e as versões
   efetivamente instaladas. Construir `Dockerfile.jpeg-converter` com
   `REVIEWED_IMAGE` apontando para a base revisada pelo ID local ou digest.
2. Validar a imagem em Docker rootless com delegação de CPU, memória,
   swap e processos via cgroup v2. Integrar o scanner oficial já
   aprovado por digest em VPC descartável e medir o prazo integral.
   São necessários um host autorizado com esses limites e acesso
   temporário ao scanner/validador oficiais via rede privada, pelo
   operador. Usar fixtures sintéticas e preservar credenciais no host.
3. Em uma atualização revisada, instalar `conversion_gateway.py` ao lado
   do ponto de entrada operacional. O instalador original recusa
   sobrescrever o arquivo operacional existente. Preservar a cópia
   anterior e seus overrides e preparar um ponto de entrada separado.
   Conferir os hashes do manifesto antes de ativar esse ponto de entrada.
4. Configurar `NEO_PRODUCTION_CONVERSION_IMAGE_ID` só com o ID
   `sha256:…` aprovado. Deixar `NEO_PRODUCTION_CONVERSION_HOMOLOGATED` e
   `NEO_PRODUCTION_CONVERSION_ENABLED` ausentes ou zero na instalação.
   Revalidar /validate antes de qualquer autorização da rota nova.
5. Para reverter, fechar o gate e restaurar somente o ponto de entrada
   e os overrides anteriores. Validar /validate e preservar o Storage
   e os recibos. Nenhuma atualização do serviço foi aplicada neste ensaio.

O contrato HTTP foi exercitado localmente. A chamada pelo cliente
privado do ChatGPT, a latência do scanner oficial e a passagem pela
VPC continuam pendentes de homologação.

## CI rootless e aceite com scanner oficial

O workflow `connect-ai-jpeg-rootless.yml` executa apenas nesta
branch quando a receita ou os ensaios mudam. O build de dependências
pode usar a rede do runner. Os testes de execução usam rede desativada.
Usa runner descartável,
checkout sem credencial persistida e daemon exclusivo no contexto
`rootless`. O ensaio lê os limites diretamente do kernel e só então
executa PNG e WebP, verifica dimensões, registra os hashes e testa
arquivos truncados. A etapa não chama o gateway publicado.

O contrato em `fb81dce0`, arquivo `candidate_service.py`, fixa
ClamAV 1.4.7 com ID local
`sha256:9b8373675bb760b3ee4407ef3877062c46208d96c8d872a6b5055ea3a0132f0a`.
Esse ID deve ser conferido no artefato aprovado pelo operador antes
do ensaio. A tag pública do ClamAV não comprova identidade com esse
artefato. Na VPC descartável, carregar o artefato aprovado, a imagem
do parser R2 aprovada e a base de assinaturas atual. Manter o socket
do ClamD local ao container. O validador já exige PING, INSTREAM,
versão de assinaturas estável antes e após o scan e assinaturas com
até 48 h. Usar o cliente candidato real com uma credencial efêmera
emitida para a VPC descartável, sem incluir segredos nos logs ou na CI
pública. Registrar separadamente tempo de leitura, conversão, parser,
scanner e tempo total observado pelo cliente, além de MIME, tamanho
e SHA-256 conferidos sobre a resposta binária. O teto de ponta a ponta
do gateway operacional é 25 s. Fechar a rota descartável e descartar a
credencial ao fim do ensaio.
