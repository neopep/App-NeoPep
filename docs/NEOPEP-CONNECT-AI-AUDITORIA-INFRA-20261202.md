# Auditoria de infraestrutura — 02/12/2026
Frente ChatGPT independente da branch integradora Codex. Base analisada c44b73b6511ec9ca07eee64f858970476e3c4dfd. Somente GET Cloudflare e transação READ ONLY Supabase, sem mutação operacional, sem alteração de arquivos Codex.
## Worker
Produção v17 21e7e3b1-3892-4279-9a08-fdac755401ce permanece 100% tráfego. Última versão armazenada v27 60824f88-e186-4e85-bca2-601789c5bf71. ETag v27 64e93d7417b4d9037c2d6643def04b8d53ac5059b59a60359986f048995b81fa. v20 4282b69d-b87d-42fa-80a7-468d0813df78 ETag 991a8a451943735c4c459ce1dc15dbd850c5ad110a72f8098ce0916a8a373313. ETags são da API e não equivalem ao hash do entrypoint. Endpoint documentado content/v2 não tem parâmetro de versão histórica; GET version retorna metadados, não código. Recuperação independente dos bytes v20 e replay exato permanecem pendentes; não efetuar rollback/deploy para recuperar código. V27 entrypoint production-entry.js SHA256 5ca79afc55627b66df9f533ff6fb84a07eeba499657fbc1a9fbbea91e469c9b0 (302393 bytes UTF-8). 18 módulos, 8 secret bindings (somente nomes/tipos verificados, valores não acessados), Hyperdrive e VPC intactos; compat 2026-11-26 nodejs_compat standard. Flags enabled/drafts/read_app=1; app_drafts/copy_text/media/jpeg/originals/commercial/chat_files=0, origens []. 
## Comparação direta dos 17 módulos externos da v27 com integrações no commit c44b73b
13 idênticos byte a byte: media-broker, production-media-editor-tools, production-media-http, production-rich-draft, staged-draft-media, media-receipt, production-media-editor, draft-plan, draft-reference-blocks, environments, production-app-drafts, production-commercial-runtime, media-plan (todos .mjs).
4 divergências:
| Arquivo | SHA256 Cloudflare v27 | SHA256 GitHub c44b73b |
|---|---|---|
| media-transfer.mjs | 9567537f7dacb391e4e1b883756fffac5dbd58a40b1950bedf305c8909c1b470 | 9c372345d8c494672be003d51dd86f63a894ba1f460a825be00933c35a4094a9 |
| media-validator.mjs | db238ecc5495a8a2d64616e03e3fd127724ead6ab833567e4037a08e31534fe7 | 595738bddcfde969dd289a8488e516e9f49f5508c764ff06e7ced5192e6f43e1 |
| production-chat-file.mjs | 72cd6bd25dab060197b81c8d5b74b6a47b67937fc68b02ae4339e23a079e2d33 | 313dd1355d7e3fce5218044dc7278e6653c2386e1ecab1ab2939b655b8b336be |
| production-media-runtime.mjs | 836601f22776c1b19aae3a6d94e33d25b5297e819023f0caca5fdc1bd19b069a | bbf7b89cebf59be002cd681c72d3e54846bd509663bf73f0f2880864b313e18d |
Não sobrescrever diferenças. Revisar cada delta após retorno Codex; módulo principal requer integração separada. Comparação confirma igualdade dos módulos indicados, não reprodução integral do Worker.
## Supabase Produção — READ ONLY
12 hashes atuais coincidem com baseline dos candidatos anteriores:
- campaign_copy_channel 3c618dbcbda0c8081b5390b10a23ffae
- neo_campaign_weekly_v1 65f4b0c46db61d1abf357dabd36ba25c
- neo_campaign_central_v1 c41b803181c6863f83940268cc4ea3b2
- neo_campaign_product_draft_v1 26f2c379dd301e948401348705eb6ec8
- neo_campaign_product_revision_v1 83197c8c19a56cf4939c7bd253e941b6
- neo_connect_ai_jpeg_draft_v1 e52da9724121e4373e7e41add0be9238
- campaign_app_draft_dates 478975d9da62eb0c09b7811dbe68606f
- neo_connect_ai_app_read_v1 8a7215f1d1cfcf449dcd483f907d69ca
- neo_connect_ai_text_draft_v1 ee655cd06f56c0995be209b434dd33df
- neo_connect_ai_connections f77eeeaa3b5f9cba228eadab6cbf7891
- neo_connect_ai_app_text_draft_v1 8b4749fd18115c2cd4444e692462b623
- connect_ai_media_ticket 9fd8a60edb585fac7f7e5a975bae0fb5
Gates drafts/app_read true, app_drafts/media/originals false, tickets=0; RPCs candidatos copy/product-gallery/batch/recurrence não instalados. Não equivale à auditoria completa do esquema/ACL/Storage ou teste concorrente. Próximo: comparar dependências do pacote Codex contra metadados completos, preparar ensaio isolado de migrações, revisar integrações exatas sobre v27 como base verificável caso v20 indisponível (registrar limitação, não afirmar replay). Nenhuma modificação operacional.
