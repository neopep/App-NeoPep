# 01442 — lembretes de pagamento pendente

Produção: ativação autorizada em 01/12/2026. Migração Supabase `shop_pending_reminders_owner_authorized_release` aplicada. Nenhum pedido aguardando pagamento no momento da liberação. A trava temporária CHECK (NOT reminders_homologated) foi removida; a relação `NOT reminders_enabled OR reminders_homologated` foi mantida. Ambos os flags foram definidos como true para a liberação administrativa após validação técnica de oito fixtures de elegibilidade (sem inserir pedidos). A função de elegibilidade agora exige ambiente production. Limites, deduplicação, bloqueio de análise e expiração foram preservados.

Entrega real no aparelho ainda não foi homologada. O worker push-dispatch de produção v9 corrigiu o campo notice; v10 separou campaign_caption do body genérico. Teste v11 mantém seu próprio isolamento. Não copiar segredos, configurações ou funções de ambiente integralmente.

Desativação operacional: utilizar a configuração administrativa de lembretes ou, se necessário, `UPDATE neo_private.shop_notice_settings_v1 SET reminders_enabled=false WHERE singleton;`. Não é necessário reverter o worker nem apagar registros. Não utilizar pedidos reais para testes sem autorização específica.
