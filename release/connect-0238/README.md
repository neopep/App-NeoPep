# Windows 0.2.38 — entrega ao canal oficial

A candidata CI sem assinatura foi gerada no SHA
`0fa7467692357f5dd6eb543419ee300ef3d97a6a`, execução 47163939883.
Artefato 15754814284, SHA-256 do ZIP
`cebd542142e250ecaff0c07e37fe916b8b68ed4f34491a77e6246f40c609838a`.
O manifesto interno vincula tamanho, hash e commit do instalador.
O commit posterior `4eab42f5` muda somente o lockfile do App.

1. No mecanismo privado oficial de Produção, selecionar o SHA com
   build Windows aprovado. Conferir perfil, canal, versão, procedência,
   tamanho e hash. Os scripts públicos `queue-reviewed-release.ps1` e
   `prepare-release.ps1` apontam para Teste e não servem a esta liberação.
2. O responsável pelo canal assina pelo procedimento oficial e valida a
   assinatura no artefato final. Registrar o novo SHA-256 calculado após a
   assinatura, a versão, o SHA do código e a aprovação no manifesto.
   O ZIP público de CI é evidência de compilação, sem autorização para
   instalação em Produção.
3. Com o pacote assinado e aprovado em máquina isolada, repetir perda de
   rede, suspensão, retomada e encerramento da bridge com janela WhatsApp
   fechada. Confirmar recuperação sem QR, grupos preservados, um único
   processo filho e ausência de reenvio incerto. Guardar apenas diagnósticos
   sanitizados. Usar o roteiro em `connect/windows/HOMOLOGACAO-0238.md`.
4. Antes de liberar, conferir a compatibilidade nativa e os gates. O SQL
   `compatibility.production.preflight.sql` lista fingerprints de oito
   funções conhecidas e descobre outras allowlists que mencionam 0.2.37.
   Formar a lista final a partir do resultado instalado, sem extrapolar
   fingerprints de 0.2.35. Não confundir presença da versão no texto com
   autorização efetiva. Conferir claim/start, reconexão e preparação, JPEG
   e formatos apenas quando autorizados, limites e caminhos reais de vídeo.
   Mídia original e álbum continuam condicionados aos seus gates separados.
5. Se necessário, manter ou restaurar a oferta 0.2.37 assinada pelo
   mecanismo oficial. Preservar o cofre DPAPI, grupos e recibos. Para
   reversão local, desativar a candidata e usar o instalador aprovado
   anterior, sem apagar a sessão. Guardar definições originais antes de
   preparar qualquer alteração de allowlist.

## Gate de evidências do PR #99

A verificação Candidata sem deploy já passou. Gate de evidências continua
NO-GO. As fixtures locais sustentam a revisão técnica, mas o gate requer
as seguintes evidências do alvo autorizado:

- URL HTTPS efetiva, redirects de Auth e hostname Turnstile.
- Conta descartável com signup, entrega SMTP/OTP e retorno da sessão.
- Duas contas e acesso anônimo aos buckets privados; prova de isolamento.
- Exclusão de conta descartável com verificação da remoção de seus arquivos.
- Exportação, restauração de amostra e evidência de backup e monitoramento.
- Validação de catálogo, registros operacionais e decisão de retenção.
- Safari/iPhone e Chrome/Android com PWA, teclado e anexos.
- Notificações homologadas ou aceite explícito do escopo reduzido.
- Registro da validação real da integração (`cloudValidated`).

Não houve alteração nos gates nem declarações novas de evidências.

## Coleta reproduzível

Executar `node release/connect-0238/run-evidence.mjs SHA production https://app.neopep.com.br relatorio.json`.
O relatório usa os 12 IDs do gate e registra o HTTPS observado sem atribuir
o deployment ao SHA informado. Em ambiente isolado e autorizado, anexar
uma captura por item com argumentos `ITEM=arquivo`. Só o hash é registrado.
O coletor não aprova evidência nem executa as operações autenticadas.
Os passos e as capturas esperadas para cada item estão em EVIDENCIAS.md.
Nesta rodada o HTTPS respondeu 200. Os contratos Windows passaram 28/28.

O preflight inclui `neo_connect_ai_windows_v1(uuid,text,jsonb)`,
identificado na candidata pública windows-control. A presença instalada
e a identidade do nono item da allowlist ainda precisam de confirmação.
Exportar as linhas como `functions` e incluir `gates` com os booleanos
`mediaOriginals` e `album` obtidos da configuração autorizada. Executar
`node release/connect-0238/verify-compatibility.mjs baseline-revisada.json observado.json`.
A baseline precisa vir da revisão autorizada, separada da observação.

Em Windows isolado, executar `collect-reconnect.ps1 -ProfileFolder CAMINHO_DO_PERFIL -Scenario rede -Output rede.json`.
Repetir com suspensão e bridge usando os valores `suspensao` e `bridge`.
O coletor registra apenas códigos WA e número de processos. O titular
registra separadamente recuperação, ausência de QR e grupos preservados.

A consulta autenticada ao repositório NeoPep-Connect-Build-Privado
retornou 404 nesta sessão. O workflow público espelhado é de Teste.
Para a candidata 0.2.38, o titular precisa informar o workflow privado
oficial de Produção e aprovar o SHA e o manifesto pós-assinatura.
O instalador CI não deve ser usado como artefato assinado.

## Candidata com empacotamento otimizado

O build Windows 47181878992 compilou o commit
`a67f892a627a0a60d8c255a861db019b58c3b76a` com Node 24.22.1.
O ZIP interno usa Deflate via 7-Zip e os 2.225 arquivos do runtime
foram comparados por caminho e SHA-256 após extração com .NET.
Nenhum arquivo foi removido para atingir o limite.

- Instalador `NeoPepConnectSetup.exe` com 49.209.344 bytes (46,93 MiB).
- SHA-256 `f363fb5305033a30a9a877f3ab1e1738f12d23073daa0da668c3fe563c29efb4`.
- ZIP interno com 47.742.783 bytes.
- Artefato externo [15764305548](https://github.com/neopep/App-NeoPep/actions/runs/47181878992/artifacts/15764305548), com instalador e manifesto.
- `NotSigned` e `updater_trust_configured=false`.

Para revisão, a alteração do empacotamento está em `connect/windows/build.ps1`
e a evidência de CI em `.github/workflows/connect-production-candidate.yml`.
O script recebe somente a chave pública via `-PublisherPublicKey` para
configurar a confiança do atualizador. A candidata foi gerada sem esse argumento.

Para a futura liberação, revisar as alterações Windows e confirmar que o SHA
selecionado é ancestral de `main`. Na esteira privada autorizada, configurar
a confiança do publicador, assinar pelo procedimento oficial e conferir o
Authenticode, o hash e o tamanho final do EXE após a assinatura. O teto continua
em 52.428.800 bytes. Preservar a 0.2.37 assinada como referência de rollback
e homologar a candidata assinada em máquina isolada antes de liberar o canal.
