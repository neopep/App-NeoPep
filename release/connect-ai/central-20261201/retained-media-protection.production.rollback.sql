begin;
-- Rollback removes the delete fence. Suspend copy and orphan-cleanup jobs beforehand.
drop trigger connect_ai_pin_retained_media on neo_private.connect_ai_retained_copies;
drop function neo_private.connect_ai_pin_retained_media();
drop table neo_private.connect_ai_retained_media_pins;
commit;
