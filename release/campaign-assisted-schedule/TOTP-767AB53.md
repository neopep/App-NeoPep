# Cadastro do autenticador no painel assistido

Base 767ab53c. O SDK Supabase cadastra e verifica o fator. O QR fica
em memória, exibido como imagem, sem serviço externo. A verificação
inicial não confirma concessão. Reinicie a operação após cadastrar
e use um código novo após o arm.

A integração futura com Segurança da conta pode reutilizar
mountAuthenticator com guarda de identidade. A remoção de fator
verificado exige recuperação revisada e sessão forte.

O broker da sessão dedicada deve renovar preventivamente no servidor,
com exclusão mútua, sem expor refresh tokens. O diagnóstico deve distinguir
renovação em curso de expiração. Não repetir confirmação automaticamente.

O vínculo multidispositivo requer intenção temporária vinculada
ao titular, conexão dedicada e sessão do navegador novo. A confirmação
deve verificar sessão viva, autenticação recente e TOTP após o arm no
registro compartilhado, consumindo a prova uma vez. Só mostrar vínculo
após recibo do servidor. Nenhum endpoint de vínculo foi instalado.
Homologar QR e confirmação/expiração em conta descartável nos três
dispositivos antes da publicação. Reverter apenas o delta de interface,
preservando os fatores cadastrados.

## Complemento de segurança da conta

O Perfil oferece Segurança da conta → Gerenciar autenticador. O painel
assistido utiliza o mesmo formulário. O início do cadastro exige sessão
verificada e login nos últimos cinco minutos (senha, OAuth ou OTP de
login). O fator inicial nunca concede autorização de campanha. A chave
manual é alternativa ao QR no mesmo telefone. Ambos são exibidos somente
na interface de cadastro e removidos após verificação ou cancelamento.

Conexões → Dispositivos de agendamento consulta
`neo_campaign_scheduling_devices_v1` com `connection_id`.
Lista aceita array de vínculos ou objeto com `devices`. Arm deve devolver
`state=armed`, `id` e `connection_id`. Confirm e revoke recebem `id`.
O navegador faz um novo TOTP após arm e consulta a lista após a operação.
O servidor deve impor vínculo à sessão, autenticação recente, replay e
autorização. Confirmar o formato das respostas com a candidata privada
antes de habilitar a implantação. RPC ausente deixa o painel sem ações.

A renovação preventiva continua dependendo do broker privado. Usar a
conexão atual, renovação serializada e verificação de elegibilidade no
servidor. O cliente trata renovação/expiração sem repetir confirmação.
A remoção de fator confirmado e recuperação de cadastro interrompido
fora da sessão aberta ainda precisam de procedimento de conta revisado.

Ensaio Chromium com SDK/RPC simulados em desktop, iPhone 13 e Pixel 7.
Usar `node tests/connect-ai-account-security-browser.cjs` com
Playwright e Chromium. Rollback reverte somente o commit público;
permaneçam os fatores, conexões e vínculos registrados.
