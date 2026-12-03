# NeoPep Connect Windows 0.2.37 candidata

Base de Campanhas `f55169e985850d8445040c2c319909a7c5b548fe`.
A árvore Windows/bridge da referência 0.2.36 foi recuperada de
`1e12d21c096771a2d269a405b581ac0c77ec8c30`. Esta é uma candidata, sem
reserva oficial de versão. A consulta de tags e releases públicos e do
repositório privado de builds não encontrou a 0.2.37.

## Recuperação e IPC

O diagnóstico WA-ENVELOPE-FORMATO vinha do tratamento de argumentos ou
formato na leitura do envelope de stdout. O código não identifica o
conteúdo da linha que falhou no equipamento. A leitura agora separa
framing, payload e cofre, ignora envelopes inválidos e registra apenas
um código IPC por processo. O heartbeat continua verificando o bridge
mesmo sem abrir a aba de conexão.

O watchdog do provedor e a recuperação do processo têm responsabilidades
distintas. A recuperação do processo mantém uma única tentativa pendente,
com intervalos de 5 a 300 segundos. O vínculo de sessão substituída ou
expirada é bloqueado no próprio cofre DPAPI. A desconexão voluntária
continua usando a remoção local e a revogação existentes. Não há
repetição automática de mensagens incertas. Preserva-se a atualização
dos grupos após confirmação da conta e a recuperação remota anterior ao
envio, com limite de sessão e sem interromper envios ativos.

## Build, assinatura e rollback

O CI compila o instalador x64 com a versão candidata e verifica seu
manifesto e SHA-256. O CI da branch pública não publica o instalador.
Para gerar o pacote de assinatura no Windows, use o PowerShell com
Node x64 24.22.1 e a chave pública oficial:

```powershell
./connect/windows/build.ps1 -Perfil Teste -Version 0.2.37 -PublisherPublicKey <chave-publica> -Output <pasta-privada>
```

O EXE contém os perfis Produção e Teste. O assinador autorizado deve
seguir a cadeia existente e recomputar o SHA-256 do EXE final caso a
assinatura modifique seus bytes. Aguardar o aceite físico em atualização
de 0.2.36, com rede, suspensão, reinício, bridge interrompida, grupos e
recibo simulado. O rollback operacional é a reinstalação aprovada da
0.2.36 com backup do perfil protegido feito no mesmo computador e
usuário Windows. Não apagar nem migrar o cofre no rollback. Uma sessão
substituída deve continuar bloqueada até decisão explícita do titular.

## Checkpoint de validação

- Fonte compilada: `38817d1a091ca104c8164bdba40c2efb0c243d5b`.
- Windows x64: execução 47115781822, job 144286269188, compilação
  e validação de manifesto aprovadas. Alvo de build staging com os
  dois perfis. O passo conferiu o SHA-256 contra o EXE gerado.
  O endpoint de download dos logs recusou acesso, portanto o valor
  do SHA-256 do instalador não foi recuperado nesta sessão.
- Suítes: App 772/772, MCP 23/23, contratos Windows 26/26,
  bridge 23/23 e álbuns/protocolo 5/5. Build e check do App aprovados.
- A seleção dos grupos continua sujeita à confirmação explícita.
  Após recuperar a conexão, o cliente atualiza a lista da conta
  confirmada e anuncia o estado conectado ao servidor.
- A origem observada da divergência do cloud.js foi o artefato
  compilado. O rebuild isolado de `src/cloud.js` de `5abc023c`
  reproduziu byte a byte o asset público, SHA-256
  `bd443b5f4c94961190618be56ee82b3f8b247210c65c3a4811716778748e8e25`.
- Campanhas cumulativas seguem no manifesto v56. TOTP autenticado
  das demais operações, arquivos grandes pelo MCP, equivalência
  de galerias e retenção com Storage/Windows físicos ainda precisam
  de homologação. Esta etapa preserva o Worker e os plugins ativos.

## Fechamento sobre 6aa55143

O monitor de socket ativo já existia. A abertura de um socket de sessão
registrada agora tem prazo de 45 segundos, mesmo com o processo bridge
responsivo. Se o prazo vencer, o socket é descartado e o backoff
existente continua. O prazo é cancelado na abertura, substituição ou
fechamento. Fechamentos sem código também seguem a política transitória.
O teste de provider reproduz a abertura travada, verifica que o clique
concorrente não abre outro socket, confirma o cancelamento após abertura
e fecha a sessão antes de uma tentativa pendente.

### Assinatura

- [ ] Gerar em Windows x64 a partir do SHA de código indicado no manifesto,
  com Node 24.22.1 e a chave pública do assinador autorizado.
- [ ] Verificar que o manifesto lista os dois perfis e o cliente contém
  a chave pública oficial. Manter as chaves privadas na máquina autorizada.
- [ ] Assinar no fluxo oficial, gerar os manifestos de atualização por
  perfil e recalcular os hashes dos arquivos finais.
- [ ] Validar assinatura, versão, tamanho e SHA-256 do pacote final antes
  de disponibilizá-lo pelo canal privado.

### Instalação controlada

- [ ] Encerrar o cliente e aguardar a fila local chegar a um estado
  conhecido. Registrar resultados incertos para conferência.
- [ ] Fazer backup do perfil da 0.2.36 sob o mesmo usuário Windows.
- [ ] Instalar a candidata assinada sobre a 0.2.36. Verificar versão,
  identidade de ambiente, dispositivo, conta e seleção de grupos.
- [ ] Verificar que a sessão válida volta a conectar sem novo QR.

### Homologação física

- [ ] Com a janela minimizada, cortar e restaurar a rede. Repetir após
  suspensão, reinicialização e interrupção controlada do processo bridge.
- [ ] Verificar uma única tentativa ativa com clique manual e comando
  programado simultâneos. Conferir grupos após reconexão.
- [ ] Confirmar que sessão substituída, revogada ou desconectada
  voluntariamente não volta a conectar sozinha.
- [ ] Simular perda do recibo durante o envio e verificar resultado
  incerto sem novo disparo. Conferir recuperação anterior ao agendamento
  com transporte simulado.

### Rollback

- [ ] Suspender a instalação e confirmar que não há envio em andamento.
- [ ] Reinstalar a versão 0.2.36 assinada e aprovada mantendo o perfil
  original. Restaurar backup somente em caso de dano, sob o mesmo usuário
  Windows. Não restaurar uma sessão revogada ou substituída.
- [ ] Conferir a versão, conta e grupos. Tratar resultados incertos por
  consulta ao histórico antes de qualquer reenvio autorizado.

### Quadro de liberação

| Fluxo | Pronto na candidata | Depende de homologação física | Depende do broker/upload real | Depende da distribuição Windows |
| --- | --- | --- | --- | --- |
| Foto, legenda, grupo, data, agenda e publicação | Central, aprovação e fila ensaiadas com JPEG sintético e recibo simulado | Conferir Windows e recibo físico após consentimento | Completar armazenamento e anexação do JPEG recebido pelo host | Usar versão assinada se a homologação incluir a 0.2.37 |
| Windows automático | Watchdog do bridge, prazo de abertura e backoff cobertos localmente | Rede, suspensão, reinício, sessão substituída e cofre real na atualização | — | Assinatura e instalação controlada |
| Duplicação rica | Ensaios locais de cópia bidirecional, retenção e exclusão da origem após finalizar | Comparação visual de galerias, álbuns, legendas e Biblioteca na Central | Homologar bytes, retenção independente e arquivos maiores no Storage | Aceite do transporte final quando houver entrega via Windows |

As cinco operações de cancelamento, substituição de agenda e criação
ou substituição de séries foram exercitadas no diálogo da Central com
respostas simuladas. A confirmação autenticada dessas operações e a
homologação de retomada e SHA-256 de arquivos maiores pelo MCP permanecem
pendentes nas respectivas integrações. Nenhum gate foi alterado.

### Manifesto final do build candidato

- Versão: 0.2.37. Plataforma: win-x64. Perfis: Produção e Teste.
- Fonte compilada: `64b2a6cf660b25922ee7e6d01f51254993596960`.
- [Build Windows e verificações](https://github.com/neopep/App-NeoPep/actions/runs/47117134598).
- Arquivos verificados: `NeoPepConnectSetup.exe`, `NeoPepConnect.exe`,
  `Microsoft.Web.WebView2.Core.dll`, `Microsoft.Web.WebView2.WinForms.dll`
  e `WebView2Loader.dll`. O `manifest.json` registra tamanho e SHA-256
  dos cinco arquivos. O instalador e os binários não foram anexados ao CI.
- [Artefato com o manifesto](https://github.com/neopep/App-NeoPep/actions/runs/47117134598/artifacts/15726453270).
  SHA-256 do ZIP do manifesto, conforme API do GitHub:
  `1f2dda481c5e5b10c07b2c49e602f560f7e8338a43ed158ee30ca8d7fb87519b`.
  Esse valor identifica o ZIP. A execução validou os hashes dos binários,
  mas o download do manifesto a partir deste ambiente recebeu HTTP 403.

## Compatibilidade nativa de Produção

A migração privada e o rollback de `7bb50f5` foram revisados por hash
e ensaiados em PGlite. O SQL original recusou a base descartável sem
uma aprovação real de Produção. Em seguida, somente no ensaio de
definições, as nove funções foram instaladas e restauradas sem executar
a guarda de release. As 29 expressões de versão foram executadas no
PostgreSQL e comparadas para 0.2.36, 0.2.37 e três versões desconhecidas.
Os grants permaneceram iguais. Esse ensaio não executou os corpos das
nove funções com o esquema de Produção. O ensaio nativo separado da
Central continua cobrindo propriedade, filas e recibo sintético.

O gate de álbuns é independente. Exige validação e aprovação explícita
da 0.2.37 antes de liberar a modalidade. O editor agora diferencia
falhas de autorização, conexão, sincronização e servidor. Quando há
um dispositivo recente e destinos elegíveis, mas o servidor continua
bloqueando o despacho, a Central identifica a versão conhecida e
orienta a conferir compatibilidade. A mensagem não muda o gate.

### Preparação da esteira oficial

1. Aplicar, em candidata baseada na main registrada, apenas o recorte
   `connect/` e o ícone consumido pelo build. O patch foi aplicado em
   checkout temporário e os arquivos resultantes coincidiram com a fonte
   do build aprovado em Teste. Preservar a revisão de origem em histórico.
2. Depois da revisão apropriada do recorte, conferir a ancestralidade de
   main, requisito da esteira privada. Preparar uma solicitação separada
   com versão, SHA integrado e perfil `production`. Nunca converter a
   solicitação staging em Production.
3. A esteira privada assina e verifica o pacote do perfil. A instalação
   de compatibilidade continua condicionada a evidência do release
   Production e à ausência de fila rica ativa. Nenhuma solicitação
   Production foi enviada nesta execução. O recorte não publica o App.
4. Verificar separadamente a indicação de compatibilidade de álbuns.
   Após as aprovações e alterações autorizadas, repetir o preflight e
   a leitura autenticada de estado antes de homologar campanhas.

O preflight local recebe a versão e um JSON auditado com
`definitions`, cujas chaves são as assinaturas exportadas pelo script,
e `album: {version, allowed}` obtido da verificação do gate nativo no
mesmo snapshot. Executar
`node scripts/check-connect-release-compat.cjs 0.2.37 snapshot.json`.
A checagem retorna falha se qualquer lista, contagem ou evidência de
álbum divergir. É um bloqueio para integrar à revisão da esteira privada,
não um mecanismo de autoaprovação. O script não consulta nem altera
bancos. A integração com a esteira privada permanece pendente.

O manifesto `manifest-windows-0237.json` contém os hashes do recorte,
migração e rollback. Nenhuma definição SQL do repositório privado foi
transferida para esta branch.

### Aceite do PR #98 e pré-validação da próxima atualização

- A branch isolada do PR mantém a fonte de execução Windows do build
  staging. O delta de CI muda a versão para 0.2.37 somente nesse PR,
  reforça o manifesto e bloqueia preview automático no Vercel. Os
  testes ajustados verificam o editor existente na main e preservam
  os gates do servidor. O gate geral de evidências permanece intacto.
- No ensaio descartável, os corpos dos diagnósticos
  `neo_campaign_rich_admin_v1` e `neo_connect_ai_windows_v1`
  foram executados com as definições privadas exatas e tabelas fixture.
  Foram aceitas 0.2.36 e 0.2.37. 0.2.38 ficou bloqueada. Foram
  rejeitados outro titular, emissor errado ou sessão expirada conforme
  o RPC. A perda de conexão retirou a prontidão. Com a fixture de
  álbuns limitada à 0.2.36, 0.2.37 seguiu pronta para campanhas sem
  álbuns. Restaurar as definições retirou novamente a prontidão
  da 0.2.37. Esse ensaio não executou os sete outros corpos com
  autorização, fila, reconexão e recibos cumulativos.
- Para a esteira privada, gerar o SQL com
  `node scripts/check-connect-release-compat.cjs 0.2.37 --snapshot-sql`.
  Depois de autorização, a etapa de verificação deve executá-lo em
  transação somente leitura no ambiente alvo, guardar o JSON em área
  privada e exigir sucesso de
  `node scripts/check-connect-release-compat.cjs 0.2.37 snapshot.json`.
  Fazer duas verificações: na candidata antes de aprovar a distribuição
  e no ambiente oficial antes de declarar compatibilidade pronta.
  Manter a assinatura e aprovação da versão como requisitos separados.
  A ligação dessa etapa à esteira privada ainda exige revisão própria.

Sequência de implantação, após aceite: confirmar SHA integrado e
ancestral de main, solicitar assinatura privada no perfil production,
validar evidências e aprovação oficial, inventariar o gate de álbuns
e conferir a fila. Com as condições satisfeitas, aplicar a candidata
privada com conferência de hash e repetir diagnósticos autenticados
e verificações de fila sem disparo. No rollback, interromper novos
agendamentos autorizados para a janela de reversão, usar a definição
exata anterior, conferir grants e recibos e manter as decisões de
assinatura e álbum separadas. Não reprocessar entregas incertas.

### Checks remotos e bloqueio remanescente da main

- PR #98, HEAD `d40da7d291376c1af1671a26d2f009c00e2ffdf0`.
  O [CI 47149059355](https://github.com/neopep/App-NeoPep/actions/runs/47149059355)
  compilou a versão 0.2.37 e verificou a versão, origem do checkout,
  perfis e SHA-256 do instalador. A fonte de execução permanece a de
  staging. A diferença em `connect/` após o recorte é um teste.
- O [CI geral 47149058892](https://github.com/neopep/App-NeoPep/actions/runs/47149058892)
  passou build, check e regressões antes de bloquear exclusivamente na
  auditoria de dependências. O gate de evidências ficou pendente por
  depender desse job. Nenhum gate de merge ou deploy foi flexibilizado.
- A correção de dependência está separada em
  `fix/ci-runtime-ws-20261203`: atualiza `ws` de 8.22.2 para 8.23.1
  no lockfile e desabilita preview da própria branch. A auditoria local
  passou com zero vulnerabilidades, e o bundle web reconstruído
  coincidiu byte a byte com o rebuild anterior.
- O SHA de solicitação production deve ser selecionado após a revisão
  e integração apropriada na main e a conclusão dos gates vigentes.
  O SHA do PR fica como referência candidata. Nenhuma solicitação à
  esteira privada foi enviada.
