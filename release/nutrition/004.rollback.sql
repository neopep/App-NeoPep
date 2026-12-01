-- Reversão operacional preserva o histórico e permite leitura/exportação/exclusão.
begin;
revoke insert (records), update (records, revision) on public.neo_nutrition from authenticated;
commit;
