# JPEG individual até 5 MiB

Base pública Windows 41fd839d. O checkpoint 9655a59e não foi localizado no App-NeoPep e o repositório privado respondeu 404. Este delta depende de reconciliação pontual com a versão instalada e seus contratos antes de uma compilação oficial.

O Windows candidato anuncia jpeg_single_5mib_v1 em claim e start. Somente uma tarefa image com jpeg_policy=jpeg_single_5mib_v1 amplia o limite de download. Produtos e álbuns continuam com 1 MiB por imagem. O bridge limita e valida a representação base64 antes de entregar a imagem. Original, vídeo, PDF, grupos, legendas, concorrência e recibos continuam nos caminhos existentes.

## Integração das RPCs

A candidata SQL contém apenas o seletor de teto, sem integração automática. Comparar as definições instaladas de neo_campaign_rich_device_v1 e das funções de publicação/revalidação de mídia antes de editar. Registrar fingerprints e backups das definições reais. Não reaplicar migrações históricas de release/campaign-rich ou 017-production-connect-029-compat.

1. No produtor, verificar tipo, tamanho e identidade da variante de entrega e manter a autorização e o Storage privado atuais. A admissão de >1 MiB exige gate explícito, inicialmente fechado.
2. No claim, filtrar tarefas que exigem 5 MiB por versão autorizada e capacidade explícita, preservando locks, sequência e destino. Um executor antigo deve continuar disponível para tarefas legadas.
3. No start, revalidar dentro da transação o gate, o mesmo dispositivo, fence, capacidade e identidade atual do JPEG antes de marcar iniciado. Emitir jpeg_policy somente se o teto negociado for 5242880. Tratar incompatibilidade antes do start sem reenviar ou alterar resultados incertos.
4. Conferir max_image_bytes no preflight, metadados do Storage, tamanho binário, SHA-256, timeouts e regressões com os dois perfis Windows. Nenhum novo formato passa pelo caminho JPEG sem conversão validada.

## Formatos de smartphone

Manter o original com MIME, tamanho, versão, resolução e SHA-256 próprios. JPEG compatível pode referenciar o próprio original quando validado. PNG, WebP, HEIC e HEIF exigem uma variante JPEG explícita e certificada pelo fluxo de conversão coordenado pelo Codex 1. MOV permanece no contrato de vídeo existente. Nunca reclassificar o original nem sobrescrever seus bytes. Registrar separadamente a identidade e o vínculo da versão entregue e preservar legendas e ordem na fila.

## Reversão

Fechar primeiro o gate de novas tarefas e impedir novas reservas de >1 MiB. Preservar tarefas e recibos existentes; não repetir disparos incertos. Depois de resolver reservas em andamento, restaurar as definições anteriores auditadas e aplicar rollback.sql. Usar a distribuição Windows assinada anterior se necessário. Candidata sem publicação, migração remota ou disparos.

## Homologação da branch

O preflight somente leitura lista as assinaturas e fingerprints para comparação no ambiente autorizado. O checkpoint privado 91e22470 retornou HTTP 404 para a conta colaboradora. A integração real requer as assinaturas, os fingerprints e as definições autorizadas de rich_admin e rich_device, ou um delta revisado pelo responsável pelo backend. O seletor isolado não modifica as RPCs.

O workflow existente compila uma candidata sem assinatura com os dois perfis e publica somente um artefato de CI, separado das versões distribuídas. A versão de compilação 0.2.38 serve ao ensaio isolado e não deve entrar no atualizador. Validar no Windows com dados sintéticos e transporte simulado, incluindo claim/start em executor legado, recusa de política ausente, limites de álbum e produto e preservação de recibos. Para reversão local, descartar a candidata e utilizar o executável assinado anterior.

## Delta de integridade para portar sobre a 0.2.39

A base privada da versão ativa precisa ser fornecida aos mantenedores para aplicar o delta sobre a fonte publicada. Não usar o instalador 0.2.38 desta branch como atualização. Reservar a próxima versão livre, sugerida 0.2.40, na esteira oficial após confirmar a base e o número disponível.

A política explícita jpeg_single_5mib_v1 exige media_integrity_required booleano verdadeiro e transport_sha256 com 64 caracteres hexadecimais. O executor confere o digest dos bytes efetivos antes do provedor e confere novamente o vínculo da sessão após o download. Tarefas antigas de até 1 MiB aceitam o contrato legado. Se o servidor enviar digest, o executor o confere. Na integração, reutilizar o verificador da 0.2.39 e preservar todas as suas validações, inclusive as de álbum e de outras mídias.

Homologar o executável resultante com transporte simulado, cobrindo SHA-256 correto, bytes alterados, digest ausente, JPEG legado e troca de conexão. Gerar manifesto e encaminhar à assinatura oficial somente após o aceite. Manter a 0.2.39 assinada como reversão e desativar o gate do backend antes de voltar a ela.
