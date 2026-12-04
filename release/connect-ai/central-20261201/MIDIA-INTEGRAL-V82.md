# Mídia incremental — candidata para v82

Base ff95b11 e checkpoint 722d4cd0. O pacote é offline e não muda
o editor publicado, a agenda, os cards ou os fluxos homologados.

## Ensaios

- Rode `NEO_REAL_MEDIA_FIXTURES=1 npm --prefix integrations/campaign-mcp test`
  com ImageMagick 7, FFmpeg/libx264, Python 3 e pdfinfo. O teste cria e
  decodifica seis arquivos válidos, incluindo MP4 e MOV acima de 1 MiB.
  As fixtures são geradas localmente e removidas depois do ensaio.
- Rode `bash release/connect-ai/central-20261201/test-converter-v82.sh
  DIRETORIO_CONVERSOR DIRETORIO_GATEWAY DIRETORIO_TEMPORARIOS`,
  com a árvore 1941357f e o gateway operacional aprovado. No workspace,
  com temporários em memória, cinco de cinco testes passaram, incluindo
  PNG/WebP válidos e 422 para corrupção, animação e formato incompatível.
  O 503 original não foi remontado de forma confiável. Ele continua
  apropriado para indisponibilidade operacional. Não houve alteração
  no mapeamento HTTP de Produção nem certificação do Ubuntu rootless.

## Contrato de integração

`verifyMediaRanges` aceita um leitor autorizado por callback. Cada
intervalo semiaberto deve retornar início, fim, total, versão, MIME
e bytes. O adaptador verifica continuidade, limite e SHA-256 integral.
Uma leitura interrompida não gera recibo. O ensaio recompõe a leitura
em intervalos sobre a mesma fixture. Isso demonstra integridade de
leitura; não implementa retomada de upload na v82.

Na integração privada, fixe a versão imutável antes da leitura e valide
status, Content-Range e identidade do objeto em cada resposta real.
Antes de retomar escrita, consulte ticket, lease e recibo. Uma resposta
incerta deve ser reconciliada pelo mesmo ticket; preserve C13 e a
certificação independente. Não divulgue caminhos privados nos recibos.

Use limites homologados na interseção entre editor, gateway,
validador, Storage e Windows. Não habilite novos formatos ou tetos
a partir das fixtures. PNG/WebP e JPEG derivado precisam manter
integridade e identidade separadas. O aceite da v82 exige repetir no
Storage e executor isolados, comparando atributos editoriais,
ordenação e legendas no editor manual, sem disparo real.

Reversão: retirar o adaptador incremental e o runner de testes,
conservando objetos e recibos. Nenhum repositório privado foi consultado
e não houve deploy, alterações de permissão ou disparos.

## Resultados

- MCP completo com fixtures reais: 158/158.
- Chromium: desktop, iPhone 13 e Pixel 7 emulados. Capa e link de
  Biblioteca, JPEG gerado, reabertura no editor, cópia em duas datas
  e agendamento manual simulado após confirmação. A fixture abre
  os menus nativos e seleciona o card pela data.
- App completo: 754/758. Falhas em configuração de build, endpoint
  de localização ausente, ficha offline PWA e domínio canônico da
  loja. Os arquivos desses testes e módulos permanecem como na base.
- O editor e a Central da candidata diferem dos arquivos da versão
  publicada 16170fe1. O teste público local não comprova equivalência
  visual com o deployment ativo.
