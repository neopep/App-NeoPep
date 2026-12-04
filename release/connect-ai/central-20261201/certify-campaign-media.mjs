import {verifyMediaRanges, verifyMediaStream} from './media-stream-proof.mjs';

// readRange is bound to the ticket's authorized destination by the broker.
// finalize must atomically compare ticket, lease and current destination
// version, then return a persisted receipt. Never retry it on this path.
export async function certifyCampaignMedia({
 ticketId, leaseId, transport, expected, readRange, approvedLimits, finalize
}) {
 if (!ticketId || !leaseId || transport?.state !== 'transport_complete' ||
     transport.offset !== expected?.size || typeof finalize !== 'function')
  throw Error('MEDIA_FINALIZATION_UNVERIFIED');
 const proof = await verifyMediaRanges(expected, readRange, approvedLimits);
 const receipt = await finalize({ticketId,leaseId,...proof});
 if (receipt?.state !== 'stored' || receipt.ticketId !== ticketId ||
     Object.keys(proof).some(field => receipt[field] !== proof[field]))
  throw Error('MEDIA_FINALIZATION_UNVERIFIED');
 return {ticketId,state:'stored',...proof};
}

// Dry run for bytes produced by the executor. There is no transport callback.
export async function collectCampaignMediaDigest(expected, observed, chunks, approvedLimits) {
 const identity = ['publicationId','revision','blockId','ordinal'];
 if (!expected?.publicationId || !expected.blockId ||
     !Number.isSafeInteger(expected.revision) || expected.revision < 1 ||
     !Number.isSafeInteger(expected.ordinal) || expected.ordinal < 1 ||
     identity.some(field => expected[field] !== observed?.[field]))
  throw Error('MEDIA_EXECUTOR_BINDING_CHANGED');
 const proof = await verifyMediaStream(expected, observed, chunks, approvedLimits);
 return {...Object.fromEntries(identity.map(field => [field,expected[field]])),...proof};
}
