# Aceite incremental de mídia v81 — 04/12/2026

Referências conferidas: checkpoint ac6e3ff3, App 229857e7, contratos
5509e6e4, conversor 1941357f e cópia retida b76bc9ec. A configuração
informada é Worker v81 e Windows 0.2.39. A fonte privada retornou
HTTP 404. O aceite C13 informado pelo titular permanece a referência
para a cópia JPEG. Não substituir o bundle da v81 por esta árvore.

## Artefatos e ensaios

O verificador offline `media-stream-proof.mjs` comprova MIME declarado,
versão observada, tamanho e SHA-256 com leitura incremental. Exige
limites explicitamente homologados pelo integrador, sem ampliar
qualquer limite de Produção. O recibo é emitido somente ao final.
A checagem de formato continua a cargo do parser/validador nativo.
Os testes usam bytes sintéticos sob seis tipos MIME, verificam
divergência de versão, truncamento e interrupção. Não constituem
homologação de decodificação por formato. Suíte MCP local 157/157.

O ensaio do conversor 1941357f usou a dependência operacional disponível
no workspace. Passaram 4/5 testes. A fixture de rejeição esperava 422
e observou 503. Revalidar com as dependências pinadas e pelo ambiente
rootless aprovado antes de incluir conversão. PNG/WebP originais e
JPEG derivado devem ter certificados distintos. Exigir escolha
explícita da derivação e manter a fonte para evitar perda silenciosa.

## Integração e reversão

1. Confrontar o bundle privado da v81 e seus bindings com a referência
   instalada. Aplicar apenas um overlay revisado. Manter C13, retomada,
   certificação independente e o gate em uso.
2. Na homologação isolada, usar arquivos reais sintéticos JPEG, PNG,
   WebP, PDF, MP4 e MOV e testar editor manual, Storage versionado,
   Ubuntu, Cloudflare e Windows. Para aumentar tetos, medir o menor
   limite entre editor, gateway, validador e executor em cada formato.
3. Usar o verificador sobre a versão imutável que chega ao executor.
   A checagem offline não autoriza transporte. Para produção, o executor
   precisa entregar os próprios bytes certificados ou uma derivação
   explicitamente aprovada. Na resposta incerta, consultar ticket,
   versão e recibo antes de retomar qualquer transferência.
4. Conferir a ordem dos blocos, álbum e legendas, dados comerciais
   vigentes, referências revogadas e cópias que continuam legíveis
   após retirar a referência de origem. Validar paridade visual nos
   dois canais e que não há escrita parcial nem nova fila.
5. Para reverter esta entrega, retirar a ferramenta offline. Para um
   futuro overlay, voltar ao bundle aprovado e manter certificados,
   reservas, objetos e recibos para reconciliação. Agendamento,
   autorização e gerenciamento ficam sob integração separada.

Nenhum deploy, SQL remoto, alteração de limites ou disparo foi executado.
