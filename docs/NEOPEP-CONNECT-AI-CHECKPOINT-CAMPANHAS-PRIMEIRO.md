
## Candidata Windows 0.2.38 — recuperação da bridge

Base isolada: `d40da7d2`, da PR #98. A evidência do titular para
0.2.37 mostrou que a sessão permanecia válida quando o clique manual
restabelecia a conexão. O estado `rede_indisponivel` encerrava o processo
sem definir uma tentativa pendente. Agora usa o mesmo agendador de
recuperação de falhas do processo, com backoff e jitter. A verificação
IPC pelo pong é separada do prazo para confirmar a conta e o socket;
a espera explícita de QR não reinicia pelo prazo de conexão.
A seleção de grupos permanece durante a recuperação. Sessões
bloqueadas pelo provedor continuam bloqueadas e a interrupção de envio
preserva o resultado incerto, sem reenvio.

Local: 28 testes de contrato Windows e 24 do bridge/provedor. A CI
gera a candidata 0.2.38 sem assinatura, sem chave oficial e sem
publicação. Para homologar fisicamente, usar máquina isolada e a sessão
de teste já vinculada, alternar a rede e suspender/retomar com a janela
do WhatsApp fora de foco, confirmar grupos e verificar ausência de
reenvio. Para reverter código, descartar a candidata e preservar a
versão instalada e o cofre; não limpar ou copiar o cofre entre perfis.

Gates consultados: PR #98 com build Windows aprovado e falha na etapa
Auditoria de dependências de Candidata sem deploy. PR #99 com Candidata
sem deploy aprovada e Gate de evidências em NO-GO, incluindo integração
real, Auth, Storage e restauração. Nenhuma exigência de evidência foi
alterada. Sem deploy, SQL remoto, disparo, assinatura ou merge.

### Encerramento técnico 0.2.38

O instalador candidato sem assinatura e seu manifesto estão na execução
Windows 47161094101. O roteiro de evidências físicas, hash do artefato,
reversão e contratos preservados estão em
`connect/windows/HOMOLOGACAO-0238.md`. O teste de socket mudo passou a
exercitar a abertura do novo socket e a ausência de tentativas paralelas.
O conversor isolado foi exercitado com PNG e WebP reais. Worker v60,
plugin V2 e certificação/fileParams não foram alterados.

### Gates e liberação da 0.2.38

O PR #98 recebeu apenas o lockfile ws 8.23.1 em `0d47a904`; a versão
assinada 0.2.37 continua separada. O PR #99 segue com evidências autenticadas
pendentes. O dossiê de liberação, rollback, ensaio físico e a consulta
somente leitura para conferir compatibilidade estão em
`release/connect-0238/`. Não houve disparo, deploy, SQL remoto ou merge.

### Evidências autenticadas

O mapa comum de pendências dos PRs #98 e #99 e a verificação do artefato Windows estão em `release/connect-0238/EVIDENCIAS.md`. Ambos os gates permanecem NO-GO.

### Ferramentas de homologação

Os coletores e o verificador offline estão em `release/connect-0238/`. HTTPS 200 observado; gates seguem pendentes de evidências autenticadas.
