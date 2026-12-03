begin;
set local lock_timeout='5s';
drop trigger connect_ai_guard_retained_object on storage.objects;
drop function neo_private.connect_ai_guard_retained_object();
commit;
