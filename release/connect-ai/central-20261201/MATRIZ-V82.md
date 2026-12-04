# Mídia v82 — delta sobre a base publicada

Base pública 16170fe1, confirmada pelo checkpoint 722d4cd0. Origem do
delta offline 93f6283. A branch anterior permanece disponível. Os
adaptadores candidatos antigos do Worker ficaram na branch anterior
para revisão separada. A árvore nova preserva editor, Central, agenda
e runtime da base publicada.

| Formato | Entrada no editor manual | Limite candidato offline | Uso por canal |
| --- | --- | --- | --- |
| JPEG | Até 50 MiB na seleção de imagem, com JPEG de até 1 MiB no caminho de arte | 1 MiB no verificador de buffer | App/WhatsApp, preservar a certificação nativa existente |
| PNG / WebP | Até 50 MiB na seleção de imagem | Conversor 1941357f recebe até 12 MiB e produz JPEG até 1 MiB | Ambos, integração de conversão ainda fechada |
| PDF | Até 50 MiB na seleção de original | 5 MiB no verificador de buffer | Ambos, limite efetivo do executor ainda a homologar |
| MP4 | Até 50 MiB na seleção de original | 5 MiB no verificador de buffer | Ambos, validar versão final e caminho de execução |
| MOV | Até 50 MiB na seleção de original | Sem teto de produção proposto | Ambos, validar formato e compatibilidade do executor |

A seleção manual não comprova transporte no Worker ou no Windows.
O verificador por intervalos recebe os limites aprovados pelo chamador.
Testes com seis arquivos válidos e vídeos acima de 1 MiB passaram.
O ensaio verifica retomada de leitura. A retomada de upload com
Storage real, lease persistido e executor ainda não foi certificada.
Nenhuma mudança no catálogo de 74 ferramentas foi aplicada.

Conversor: 5/5 testes locais com temporários graváveis. Entradas
inválidas retornaram 422 e o teste de gate desligado retornou 503.
O 503 inesperado anterior não foi reproduzido com rastreio suficiente
para atribuir a causa. Preservar a distinção entre indisponibilidade e
arquivo rejeitado. Ainda falta ensaio com a imagem Ubuntu aprovada.

Integração: transportar somente as adições offline para o ambiente
isolado, comparar o SHA-256 e homologar o adaptador real de Storage,
o scanner e o executor sem disparo. Fixar versão, MIME, tamanho, SHA-256
e limites em cada etapa. Reconciliar o mesmo ticket e o recibo antes de
retomar escrita. Manter C13 e conferir a descoberta das 74 ferramentas
antes e depois. Retirar os módulos offline para reverter este delta.
Não remover recibos, arquivos, versões ou reservas existentes.

## Resultados sobre a base publicada

Build e check passaram. MCP público da base publicada com as fixtures
adicionadas passou 25/25. Os quatro arquivos que continham falhas no
recorte anterior passaram 25/25 juntos nesta base, sem alteração nos
módulos correspondentes. Chromium passou com o editor publicado em
desktop, iPhone e Android emulados, usando Storage e agenda simulados.
O teste cobre capa e link de Biblioteca, reabertura, duplicação em duas
datas e agendamento manual simulado. Não certifica envio pelo Windows.
