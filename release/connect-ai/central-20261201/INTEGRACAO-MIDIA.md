# Integração candidata de mídia v82

Base 7baa3b9. O delta adiciona adaptadores independentes e mantém a
Central, o editor, as ferramentas, C13 e o agendamento fora do diff.

| Operação | Onde executa | Evidência nesta entrega |
| --- | --- | --- |
| Leitura, SHA-256 e retomada TUS | Worker/Storage, com limite por canal | Adaptador e teste local de protocolo; Storage real pendente |
| Álbum, legendas, links, Biblioteca e cópia | Contratos nativos na nuvem | Editor e fixtures da base; equivalência real adicional pendente |
| PNG/WebP para JPEG | Ubuntu, quando habilitado e disponível | Testes locais anteriores; serviço instalado não acessado |
| Entrega WhatsApp e digest do buffer final | Executor Windows | Ensaio físico sem transporte pendente |
| Rascunhos e agenda App | Nuvem | Fluxos publicados preservados |

Execute `bash release/connect-ai/central-20261201/homologar-midia.sh`
da árvore candidata, com dependências MCP, Chromium, Playwright,
ImageMagick, FFmpeg, Python e pdfinfo. Os três argumentos opcionais
habilitam o ensaio local do conversor. O roteiro não usa credenciais
nem dispara mensagens.

## Integração privada revisável

1. Transportar apenas os módulos e testes deste delta. Preservar o
   catálogo de 74 ferramentas e os módulos e bindings atuais da v82.
   Não anunciar uma capacidade nova até concluir a homologação.
2. Vincular ticket, conta, objeto e URL TUS existente no broker.
   Persistir a URL no servidor e validar host e caminho antes de enviar
   credenciais. O leitor de origem deve fixar a versão imutável real.
   A função faz HEAD antes de escrever e PATCH com o offset observado.
   Uma resposta incerta interrompe a operação; uma retomada explícita
   consulta o mesmo upload. Testar perda de resposta, 409 e expiração
   com bucket sintético isolado. Nenhuma URL nova é criada pelo adaptador.
3. Offset completo comprova transporte. Certificar versão, comprimento
   e hash lidos do objeto de destino antes de finalizar o ticket.
   Nunca enviar o buffer ao executor antes do aceite de integridade.
   No Windows 0.2.39 isolado, usar as seis fixtures válidas e substituir
   o transporte por um coletor de digest. Comparar bytes, ordem, MIME
   e versão. Registrar incompatibilidades sem marcar envio.
4. Ligar a verificação de disponibilidade somente às operações de
   conversão. O adaptador suprime sondagens concorrentes e esperar
   o intervalo após falha antes de sondar novamente. Se o host Ubuntu
   estiver desligado, operações que exigem conversão ficam indisponíveis
   até o serviço voltar. JPEG e os caminhos sem conversão mantêm gates
   próprios. A sondagem não repete upload ou conversão.
5. Para localizar um 503 real, registrar códigos sanitizados por fase:
   verificação do gate, disponibilidade do processo, dependências,
   temporários graváveis, timeout e validador. O 503 anterior não teve
   causa comprovada. Ensaios posteriores passaram com temporários em
   memória. Não transformar indisponibilidade em rejeição de conteúdo.

Rollback: retirar o delta da integração privada e manter as URLs TUS
persistidas, objetos, tickets e recibos para reconciliação. Não alterar
gates existentes nem cancelar operações registradas.

Sem alvo isolado autorizado, Storage real, Ubuntu e Windows não foram
acionados. Testes novos usam fixtures locais, incluindo perda de
resposta após aceite de um chunk acima de 1 MiB, retomada por offset
e recuperação da disponibilidade por nova sondagem.

## Certificação antes de finalizar

O adaptador `certifyCampaignMedia` recebe o resultado do TUS e relê
o destino versionado em intervalos, com tamanho, MIME e SHA-256.
O broker precisa vincular o leitor ao destino autorizado do ticket.
A finalização nativa deve comparar atomicamente ticket, lease e versão
atual antes de persistir o recibo. Em resposta incerta, consultar o
ticket existente e reconciliar o recibo. O adaptador não repete a
finalização automaticamente.

`collectCampaignMediaDigest` é a interface de homologação sem envio.
Ela compara publicação, revisão, bloco e posição antes de verificar
a versão e os bytes. O ensaio público utiliza arquivos válidos dos seis
formatos. Na integração privada, ligar esse coletor à saída real do
executor Windows isolado, com o transporte desabilitado. Se a mídia
for convertida, o digest esperado deve corresponder à derivação
explicitamente aprovada. O coletor não autoriza a entrega.

Para o overlay v82, ligar os adaptadores depois da revisão dos
contratos existentes de álbum, legenda e produtos. Comparar manual e IA
com o mesmo rascunho, após salvar, reabrir, editar, duplicar e alterar a
data. Verificar legenda geral na primeira foto e link do produto após
a legenda sem duplicá-los nas demais fotos. Conferir capas, preços,
links e referências da Biblioteca no payload nativo. Os 74 descritores
e os limites instalados precisam permanecer idênticos. O rollback
retira a ligação dos adaptadores e conserva os recibos e objetos.

Validação local deste delta: suíte MCP 31/31 com fixtures reais,
build e check aprovados e Chromium aprovado para reabertura,
Biblioteca e duplicação por data com serviços simulados. Storage
real, executor físico e paridade ponta a ponta na v82 continuam
pendentes de integração privada. Nenhum deploy ou disparo.
