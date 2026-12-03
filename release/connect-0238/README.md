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
