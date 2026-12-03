# Aceite local de Campanhas avançadas

A branch de homologação parte do HEAD da integradora nativa
`desenvolvimento/connect-ai-dependencias-nativas-20261203`,
`5509e6e49a4c4f956109bdfac54e69695056c0ea`. O checkpoint cumulativo
`eaca6dbdff8af04f88cf30207d38357207cd10e0` é a referência operacional
para a v62. A branch de homologação foi excluída do deploy automático
da Vercel antes do push.

## Matriz de aceite

| Frente | Evidência local | Aceite restante |
| --- | --- | --- |
| Galeria comercial | Prévia com link para produto público elegível, ordem de legenda e link, fingerprint da confirmação e recusa de oferta vencida, preço divergente ou estoque ausente. O editor só oferece aplicar o selo quando a oferta é elegível. | Conferir o selo renderizado, mosaico e preço no editor autenticado, com produto sintético e oferta expirada entre prévia e confirmação. |
| Biblioteca e anexos | PGlite testa permissões de campanha distintas de download, aprovação por arquivo e recusa de referência revogada. A regressão de legenda testa foto individual, sequência e álbum com marcador geral, sem fraturar o grupo. | Conferir URL temporária, capa, arquivo original e ordem em desktop e celular com sessão autorizada. |
| PDF, vídeo e álbuns | Testes simulam upload binário, classificação MP4/MOV, limite do editor, álbum de 2–4 imagens e gate independente. A bateria do editor confirma que separar uma legenda mantém ordem e composição. | Validar bytes e recibo no executor em ensaio autorizado. Os tetos manuais e os tetos do MCP/Windows são independentes. |
| App rico | Fixture PostgreSQL 16 executa o gravador candidato sobre tabelas sintéticas e a função nativa de cópia. A suíte do App exercita público, controles de exibição e contratos de push. | Validar prévia e configuração autenticadas, com entrega desabilitada. Aceite do provedor de push exige homologação específica posterior. |
| Duplicação bidirecional e retenção | PostgreSQL 16 descartável testa cópia nos dois sentidos, revisão, revogação da Biblioteca, corrida, recibo de destino e permanência após excluir a origem na fixture. Verifica filas vazias. | Repetir a remoção da origem e o hash de download pela API Storage descartável. Aprovar explicitamente adaptações de álbum, galeria ou capa quando a equivalência não existir. |
| Planejamento, lote, recorrência, edição e cancelamento | PGlite testa rollback integral de lote App. Os testes da Central exercitam revisão, arm, TOTP simulado, recibo, sessão revogada, repetição, cancelamento e efeitos sobre ocorrências. | Validar TOTP e recibos com sessões reais de um ambiente isolado, sem ativar entregas. |
| MCP e editor manual | Catálogo local e contratos públicos exercitados pela suíte MCP. Checkpoint operacional registra 66 ferramentas, JPEG direto habilitado e PNG/WebP em espera. | Enumerar os schemas da sessão v62 e cruzar produção de rascunho, edição manual, publicação, recibos e efeitos de cada operação. |

O catálogo local é uma referência de desenvolvimento. As 66 ferramentas
do Worker v62 são informação do checkpoint operacional e não foram
consultadas nesta execução. As lacunas a validar incluem limites reais
de MP4/PDF, retenção de originais fora da fixture, capas e galeria
comercial em cópias entre canais, configuração completa do App e
recibos de operações críticas. A visibilidade de uma ferramenta não
constitui aceite funcional nem autoriza executá-la.

## Conversor privado e contrato do cliente

O artefato de fontes pode ser reproduzido com `git archive` a partir
de `1941357fc179c0e119652948c9fde1983dece352`, selecionando os caminhos
do manifesto de conversão e os próprios manifesto, workflow e evidências.
Em host autorizado, executar da raiz
`bash integrations/campaign-mcp/validator-candidate/verify-rootless-converter.sh`.
O comando usa o contexto Docker `rootless`, constrói a base com índices
Debian assinados e exige CPU, memória, swap e PIDs efetivos pelo cgroup
antes de converter. Não requer acesso ao Worker, à conta ou aos dados
de campanhas. Para o ensaio HTTP, o operador provisiona o parser
e scanner oficiais aprovados e a VPC descartável conforme o guia
do conversor. Não foram repetidos os ensaios dos runners incompatíveis.

A integração documentada do Worker candidato prevê PNG/WebP até 12 MiB,
JPEG convertido até 1 MiB e nova validação de digest e autorização antes
de criar ticket. A rota privada exige POST, Bearer, política
`neopep-media-validation-v1`, MIME exato e `Content-Length` único. O
sucesso é JPEG binário com tamanho e SHA-256 dos bytes convertidos. O
cliente deve separar recusas e indisponibilidade de sucesso e comparar
os bytes com o hash recebido. O limite externo de 25 s deve ser medido
com scanner e cliente reais. Os tetos internos separados de leitura,
processo, limpeza e certificação não demonstram que a soma cabe nesse
prazo. O gate de conversão deve permanecer fechado. A implementação
privada do Worker não foi acessada ou modificada.

## Reprodução e rollback

Executar `npm run build`, `npm run check`, `npm test` e
`npm test --prefix integrations/campaign-mcp` com os lockfiles.
Para repetir a fixture PostgreSQL 16 em container isolado, executar
`NEO_RETAINED_POSTGRES_RACE=1 node --test integrations/campaign-mcp/tests/app-rich-copy.test.mjs`
com a imagem por digest já descrita no teste. Para revisão de aceite,
usar apenas fixtures e não promover a branch. Reverter o commit do
editor para restaurar o comportamento anterior. A candidata não
introduz migração, mudança de contrato privado ou gate adicional.

## Resultados de 3 de dezembro de 2026

- Build e check aprovados.
- App 778/778, MCP 23/23 e recorte de galeria/legendas 15/15.
- Fixture PostgreSQL 16 descartável 1/1, incluindo concorrência entre
  conexões independentes e verificação de filas vazias. A remoção da
  origem nessa fixture foi feita nas linhas sintéticas de Storage.
- Arquivo de fontes do conversor extraído e 14 hashes internos
  verificados. SHA-256 do TAR.GZ
  `4bee21417e0adfc2f8e1b43fcd30f83c3eec1d9da35f258e0ec642f6cf1bae83`.
- Nenhum deploy, SQL remoto, disparo, permissão ou gate alterado.
