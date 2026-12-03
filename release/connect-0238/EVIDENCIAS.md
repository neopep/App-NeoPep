# Evidências de liberação Windows e App

Os PRs #98 (`0d47a904`) e #99 (`37cb698a`) passaram na candidata
sem deploy e falharam nos mesmos 12 itens do gate. O #98 passou também
no build dual-profile. A verificação pública de `https://app.neopep.com.br/`
retornou HTTP 200 e TLS válido. O resultado vale para esse domínio e
não vincula a URL ao SHA candidato de nenhum dos PRs.

| Item | Evidência existente | Evidência necessária para o gate |
| --- | --- | --- |
| public_url_https | Smoke HTTP 200 e TLS válido no domínio oficial | Registro da URL aprovada, SHA efetivo, certificado e redirecionamentos |
| auth_redirects_captcha | Cobertura local do fluxo | Captura da lista de URLs permitidas e do callback concluído com Turnstile no hostname correto |
| auth_email_delivery | Contrato Auth existente | Conta descartável, horário de solicitação e entrega SMTP/OTP, sessão confirmada. Omitir código e endereço completo |
| two_account_isolation | Fixtures locais de ACL/RLS | Conta A lê seu registro sintético, conta B recebe recusa para o mesmo identificador |
| private_storage | Validação local de integridade | Mesmo objeto sintético acessível pelo titular e recusado para B e anônimo, com status HTTP e SHA-256 do download autorizado |
| delete_account | Contrato e testes locais | Exclusão autorizada de conta sintética no alvo isolado, confirmação da ausência de sessão, registros e objetos |
| export_restore | Procedimento e exportações relatados | Manifesto com contagens e hashes antes e depois de restaurar uma amostra sintética em ambiente descartável |
| catalog_release | Migrações e inventário já relatados | Identificação do alvo e do SHA, leitura autorizada e recusa com conta sem acesso, usando item sintético |
| backup_monitoring | Backup relatado e autoteste offline | Recibo de restauração e registro sanitizado de verificação de disponibilidade e monitoramento |
| legal_operations | Identificação informada | Aceite do responsável para retenção, operadores, atendimento e direitos |
| iphone_android | Cobertura local de interface | Vídeo curto ou capturas com versão do navegador e dispositivo, instalação e atualização PWA, teclado e anexos |
| notifications_scope | Cobertura local dos estados | Evidência de notificação em ambiente isolado ou aceite explícito do escopo limitado a avisos internos, sem disparos reais |

O campo `cloudValidated` permanece pendente até registrar a execução
real autorizada. As capturas devem indicar ambiente, SHA, data, perfil
e resultado e ocultar credenciais, OTP e dados de conta. A validação
destrutiva usa somente contas e objetos sintéticos descartáveis.

## Compatibilidade e liberação 0.2.38

O artefato CI 15754814284 está disponível e seu digest ZIP continua
`cebd542142e250ecaff0c07e37fe916b8b68ed4f34491a77e6246f40c609838a`.
É um candidato sem assinatura. A verificação dos nove contratos exige
o inventário autorizado das definições instaladas, incluindo o nono RPC
e os estados independentes dos gates de mídia original e álbum. A consulta
preflight já preparada serve para capturar os fingerprints, com acesso
somente leitura. Nesta rodada nenhum SQL remoto foi executado.

O titular deve iniciar a assinatura pelo mecanismo privado aprovado,
validar Authenticode e o hash final e aprovar o manifesto no canal correto.
Em Windows isolado, testar queda e retorno de rede, suspensão e retomada,
e encerramento só da bridge, com a janela WhatsApp fechada. Registrar
reconexão sem QR, grupos preservados, processo único e ausência de
reenvio incerto. Em caso de regressão, suspender a oferta 0.2.38 pelo
canal oficial, manter o canal no último pacote aprovado e reinstalar
localmente a 0.2.37 assinada, com o mesmo usuário e cofre DPAPI. Verificar
versão, sessão e grupos antes de voltar a habilitar execução de campanhas.

Nenhum gate foi desabilitado. Sem merge, deploy, SQL remoto, assinatura
ou disparo.
