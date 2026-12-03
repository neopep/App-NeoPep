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
