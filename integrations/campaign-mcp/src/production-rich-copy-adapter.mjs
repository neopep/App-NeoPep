// Native integration seam. The injected commit owns the transaction, locks,
// replay ledger and retained Storage copies. It must never enqueue delivery.
const validChannel = value => value === 'app' || value === 'whatsapp';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function createProductionRichCopy({
 enabled = false, authorizeCurrent, nativePreview, nativeCommit
} = {}) {
 if (!enabled) return undefined;
 if ([authorizeCurrent, nativePreview, nativeCommit].some(fn => typeof fn !== 'function'))
  throw Error('INVALID_CONFIGURATION');
 async function authorize(principal) {
  if (principal?.environment !== 'production' || !principal.ownerId || principal.revoked ||
      principal.campaignAdmin !== true ||
      !['campaigns:read', 'campaigns:drafts'].every(scope => principal.scopes?.includes(scope)) ||
      await authorizeCurrent(principal) !== true) throw Error('FORBIDDEN');
 }
 return async function copy(principal, input) {
  await authorize(principal);
  if (!uuid.test(input?.campaignId || '') || !validChannel(input.sourceChannel) ||
      !validChannel(input.targetChannel) || input.sourceChannel === input.targetChannel ||
      !['preview', 'commit'].includes(input.phase)) throw Error('INVALID_DRAFT');
  const selection = {campaignId: input.campaignId, sourceChannel: input.sourceChannel,
   targetChannel: input.targetChannel};
  if (input.phase === 'preview') {
   const preview = await nativePreview(principal, selection);
   if (preview?.ownerId !== principal.ownerId || preview.campaignId !== selection.campaignId ||
       preview.sourceChannel !== selection.sourceChannel || preview.targetChannel !== selection.targetChannel ||
       !uuid.test(preview.previewId || '') || !Array.isArray(preview.incompatibilities))
    throw Error('COPY_NOT_CONFIRMED');
   const reasons = ['unsupported_block', 'reference_revoked', 'media_unverified',
    'destination_incompatible', 'commercial_data_changed'];
   if (preview.incompatibilities.some(reason => !reasons.includes(reason))) throw Error('COPY_NOT_CONFIRMED');
   return {previewId: preview.previewId, incompatibilities: [...preview.incompatibilities]};
  }
  if (!uuid.test(input.previewId || '') || !uuid.test(input.requestId || ''))
   throw Error('INVALID_DRAFT');
  const receipt = await nativeCommit(principal, {...selection, previewId: input.previewId, requestId: input.requestId});
  if (receipt?.ownerId !== principal.ownerId || receipt.state !== 'draft' ||
      receipt.sourceCampaignId !== selection.campaignId || receipt.targetChannel !== selection.targetChannel ||
      receipt.requestId !== input.requestId || receipt.previewId !== input.previewId ||
      !uuid.test(receipt.campaignId || '') || receipt.campaignId === selection.campaignId)
   throw Error('COPY_NOT_CONFIRMED');
  return {campaignId: receipt.campaignId, state: receipt.state};
 };
}
