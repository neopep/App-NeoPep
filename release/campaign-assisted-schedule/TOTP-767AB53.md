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
