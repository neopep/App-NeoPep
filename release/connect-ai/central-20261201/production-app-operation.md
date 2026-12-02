# Confirmação de operações App em Produção

Instale o candidato após a confirmação compartilhada e o SQL gerado de operação Production. O candidato adiciona apenas uma tabela privada com gate fechado e uma RPC específica do App. O gate nativo da Central e os recibos existentes pertencem ao aplicativo. A reversão deve preceder a reversão da confirmação compartilhada para preservar o histórico em uso.

| Ação do candidato | Contrato nativo | Comportamento |
| --- | --- | --- |
| `app_publish` | Central `app_publish` → despacho `publish_app` | Publicação imediata de uma revisão aprovada. |
| `app_activate` | Central `app_publish` → despacho `publish_app` | A ativação da publicação ocorre na mesma mutação nativa. |
| `app_schedule` | Central `app_schedule` → despacho `publish_app` | A revisão salva fornece a data e a hora em São Paulo. A abertura usa o intervalo nativo no registro App. |

O servidor MCP poderá expor apenas `preview` e `status` após integrar o adaptador com `campaigns:publish`. `review`, `arm` e `confirm` pertencem ao editor autenticado. O navegador deve mostrar a prévia retornada pela RPC, armar a revisão visível e então iniciar uma verificação TOTP nova. A mesma sessão Supabase deve executar as três etapas. Confirmação e execução formam uma transação. O índice compartilhado com WhatsApp rejeita reutilização do mesmo evento TOTP. O recibo `registered` representa o registro nativo, sem inferir visualização ou entrega de push.

A primeira homologação é de textos e links, com público geral, segmento ou plano autorizado, intervalo e pop-up nativos. Push exige evidência adicional do contrato de legendas e entrega. Mídia, galeria comercial e referências dependem da retenção e da autorização de uso até a entrega. O caminho de configuração MCP atual conserva `planned_local`; primeiro salve a data na Central e depois solicite a prévia de programação.

Antes de homologar, compare o código instalado de `neo_campaign_central_v1`, `campaign_app_central`, `neo_campaign_dispatch_admin_v1`, `campaign_popup_blocks`, `campaign_app_settings_valid` e `neo_campaign_app_report_014` com as assinaturas e formas de retorno esperadas. O candidato usa o mesmo bloqueio de publicação do editor. Teste corrida com alteração da revisão e duas confirmações simultâneas com conexões PostgreSQL independentes em banco descartável. Os testes PGlite executam o candidato de ponta a ponta localmente, com o validador real de configurações e uma fixture para a mutação nativa. A equivalência do schema implantado e o TOTP com sessão real seguem como verificações da homologação.
