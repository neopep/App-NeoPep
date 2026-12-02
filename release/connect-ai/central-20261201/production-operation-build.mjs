import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const base = new URL('./operation-native.teste.candidate.sql', import.meta.url);
const reviewedSha256 = '330a8ce34c770ee34d07c9f434576ee879f33a86443a3a6aa9cff4d2440b8c49';

const preflight = `begin;
-- Verify prerequisites before creating any objects. Signature checks do not establish parity.
do $$
begin
 if to_regprocedure('public.neo_campaign_operation_browser_v1(text,jsonb)') is not null then
  raise exception 'production_operation_browser_already_present';
 end if;
 if to_regprocedure('neo_private.connect_campaign_consume_confirmation(uuid,uuid,text,uuid,uuid,integer,text,text)') is null
  or to_regclass('neo_private.connect_campaign_operation_confirmations') is null
  or to_regprocedure('neo_private.campaign_admin_allowed()') is null
  or to_regprocedure('public.neo_campaign_central_v1(text,jsonb)') is null
  or to_regprocedure('public.neo_campaign_wa_sync(text,uuid,jsonb)') is null
  or to_regprocedure('public.neo_campaign_weekly_v1(text,jsonb)') is null
  or to_regclass('auth.sessions') is null
  or to_regclass('neo_private.campaign_wa_rich_batches') is null
  or to_regclass('neo_private.campaign_wa_rich_messages') is null
  or to_regclass('neo_private.campaign_weekly_occurrences') is null
  or to_regclass('neo_private.connect_wa_selected_groups') is null then
  raise exception 'production_operation_dependencies_missing';
 end if;
end;
$$;`;

const reviewed = `if p_phase='review' then
   update neo_private.connect_production_operation_previews set reviewed_browser_session=session_id
    where id=proposed.id;
  end if;
  `;

export function buildProductionOperationSql(source = readFileSync(base, 'utf8')) {
 if (createHash('sha256').update(source).digest('hex') !== reviewedSha256) {
  throw Error('Teste operation SQL changed. Review the Production port before updating its source hash.');
 }

 return source
  .replace('begin;', () => preflight)
  .replaceAll('qnuluspqfazdppciermw', 'cpslafpzjtbpmoxxysaa')
  .replaceAll("'test'", "'production'")
  .replaceAll('["test",', '["production",')
  .replaceAll('connect_campaign_operation_gate', 'connect_production_operation_gate')
  .replaceAll('connect_campaign_operation_previews', 'connect_production_operation_previews')
  .replaceAll('connect_campaign_operation_totp_once', 'connect_production_operation_totp_once')
  .replaceAll('connect_campaign_assert_album_queue', 'connect_production_operation_assert_album_queue')
  .replaceAll('from public,anon,authenticated;', 'from public,anon,authenticated,service_role;')
  .replace(' add column if not exists album_queue_expectation jsonb,',
   ' add column if not exists reviewed_browser_session uuid,\n add column if not exists album_queue_expectation jsonb,')
  .replace('select g.media_execution_verified into media_execution_verified',
   'select false into media_execution_verified')
  .replace(" if p_phase in ('confirm','review','status','arm') then",
   ` if p_phase is distinct from 'preview' and p_phase is distinct from 'status' then
  session_id:=nullif(auth.jwt()->>'session_id','')::uuid;
  perform 1 from auth.sessions s where s.id=session_id and s.user_id=actor
   and (s.not_after is null or s.not_after>clock_timestamp()) for share;
  if not found then raise exception 'campaign_operation_browser_session_required' using errcode='42501';end if;
 end if;
 if p_phase in ('confirm','review','status','arm') then`)
  // The session check now also covers review and takes locks in the same order for browser phases.
  .replace(/  if p_phase in \('arm','confirm'\) then\n[\s\S]*?   if p_phase='confirm' then/, "  if p_phase='confirm' then")
  .replace("   end if;\n  end if;\n  if proposed.result", "  end if;\n  if proposed.result")
  .replace("  if p_phase='arm' then", `  if p_phase='arm' then
   if proposed.reviewed_browser_session is distinct from session_id then
    raise exception 'production_operation_browser_review_required' using errcode='42501';end if;`)
  .replace("return jsonb_build_object('id',proposed.id,'action',op", reviewed + "return jsonb_build_object('id',proposed.id,'action',op")
  .replace("return jsonb_build_object('id',proposed.id,'campaign_id',campaign", reviewed + "return jsonb_build_object('id',proposed.id,'campaign_id',campaign");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 process.stdout.write(buildProductionOperationSql());
}
